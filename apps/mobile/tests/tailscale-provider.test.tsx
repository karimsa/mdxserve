import { describe, expect, it, jest } from "@jest/globals";
import { act, renderHook, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";
import type { FetchLike } from "../src/tailscale/api";
import { createMemorySecretStore, type SecretStore } from "../src/tailscale/key-store";
import { TailscaleProvider, useTailscale } from "../src/tailscale/TailscaleProvider";

const KEY = "tskey-api-kExAmPlE1CNTRL-0123456789abcdefABCDEF";
const NEW_KEY = "tskey-api-kOtHeR1CNTRL-0123456789abcdefWXYZ";

function answering(status: number, body: unknown) {
	return jest.fn<FetchLike>(async () => new Response(JSON.stringify(body), { status }));
}

function renderWith(store: SecretStore, fetchFn: FetchLike) {
	const wrapper = ({ children }: { children: ReactNode }) => (
		<TailscaleProvider store={store} fetchFn={fetchFn}>
			{children}
		</TailscaleProvider>
	);
	return renderHook(() => useTailscale(), { wrapper });
}

describe("TailscaleProvider", () => {
	it("reads a saved key as connected, and as rejected once Tailscale refuses it", async () => {
		const { result } = await renderWith(createMemorySecretStore(KEY), answering(401, {}));
		await waitFor(() =>
			expect(result.current.status).toEqual({
				kind: "connected",
				hint: "CDEF",
				deviceCount: undefined,
			}),
		);
		await act(async () => {
			expect(await result.current.listDevices()).toEqual({ kind: "rejected" });
		});
		expect(result.current.status).toEqual({ kind: "rejected", hint: "CDEF" });
	});

	it("says no-key and makes no request without a key", async () => {
		const fetchFn = answering(200, { devices: [] });
		const { result } = await renderWith(createMemorySecretStore(), fetchFn);
		await waitFor(() => expect(result.current.status).toEqual({ kind: "none" }));
		await act(async () => {
			expect(await result.current.listDevices()).toEqual({ kind: "no-key" });
		});
		expect(fetchFn).not.toHaveBeenCalled();
	});

	it("saves a new key only after Tailscale accepts it, and bumps the generation", async () => {
		const store = createMemorySecretStore();
		const { result } = await renderWith(
			store,
			answering(200, { devices: [{ name: "a.tail1.ts.net" }] }),
		);
		await waitFor(() => expect(result.current.status.kind).toBe("none"));
		const before = result.current.generation;
		await act(async () => {
			expect(await result.current.save(NEW_KEY)).toEqual({ kind: "ok" });
		});
		expect(await store.get()).toBe(NEW_KEY);
		expect(result.current.status).toEqual({ kind: "connected", hint: "WXYZ", deviceCount: 1 });
		expect(result.current.generation).toBe(before + 1);
	});

	it("says so when the keychain refuses the key, and keeps none", async () => {
		const store: SecretStore = {
			...createMemorySecretStore(),
			set: async () => Promise.reject(new Error(`keychain ${NEW_KEY}`)),
		};
		const { result } = await renderWith(store, answering(200, { devices: [] }));
		await waitFor(() => expect(result.current.status.kind).toBe("none"));
		await act(async () => {
			expect(await result.current.save(NEW_KEY)).toEqual({
				kind: "error",
				message: "The key could not be saved in this phone's keychain.",
			});
		});
		expect(result.current.status.kind).toBe("none");
	});

	it("removes the key", async () => {
		const store = createMemorySecretStore(KEY);
		const { result } = await renderWith(store, answering(200, { devices: [] }));
		await waitFor(() => expect(result.current.status.kind).toBe("connected"));
		await act(async () => {
			expect(await result.current.remove()).toEqual({ kind: "ok" });
		});
		expect(await store.get()).toBeNull();
		expect(result.current.status).toEqual({ kind: "none" });
	});
});
