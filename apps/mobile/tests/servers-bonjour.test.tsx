import { describe, expect, it } from "@jest/globals";
import { act, renderHook } from "@testing-library/react-native";
import type { BonjourBrowserNative } from "../modules/bonjour-browser";
import { parseServices, useBonjour } from "../src/discovery/bonjour";

function fakeNative() {
	const listeners = new Map<string, (event: never) => void>();
	const calls: string[] = [];
	const native = {
		start: (type: string) => calls.push(`start ${type}`),
		stop: () => calls.push("stop"),
		addListener: (name: string, listener: (event: never) => void) => {
			listeners.set(name, listener);
			return { remove: () => listeners.delete(name) };
		},
	} as unknown as BonjourBrowserNative;
	const emit = (name: string, event: unknown) =>
		act(async () => (listeners.get(name) as ((value: unknown) => void) | undefined)?.(event));
	return { native, calls, listeners, emit };
}

describe("parseServices", () => {
	it("decodes the list and says what is wrong with one that does not decode", () => {
		expect(parseServices('[{"name":"box","txt":{"v":"1"}}]')).toEqual({
			kind: "ok",
			services: [{ name: "box", txt: { v: "1" } }],
		});
		expect(parseServices("{")).toEqual({
			kind: "error",
			message: "The browser sent something that is not JSON.",
		});
		expect(parseServices('[{"name":1}]').kind).toBe("error");
	});
});

describe("useBonjour", () => {
	it("is unavailable without the native module (Expo Go)", async () => {
		const { result } = await renderHook(() => useBonjour(true, null));
		expect(result.current).toEqual({ kind: "unavailable" });
	});

	it("browses only while active, and stops when it turns inactive or unmounts (L2)", async () => {
		const fake = fakeNative();
		const { result, rerender, unmount } = await renderHook(
			({ active }: { active: boolean }) => useBonjour(active, fake.native),
			{ initialProps: { active: false } },
		);
		expect(result.current).toEqual({ kind: "idle" });
		expect(fake.calls).toEqual([]);
		await rerender({ active: true });
		expect(fake.calls).toEqual(["start _mdxserve._tcp"]);
		await fake.emit("onServices", { services: '[{"name":"box","txt":{}}]' });
		expect(result.current).toEqual({ kind: "browsing", services: [{ name: "box", txt: {} }] });
		await rerender({ active: false });
		expect(fake.calls).toEqual(["start _mdxserve._tcp", "stop"]);
		expect(fake.listeners.size).toBe(0);
		await rerender({ active: true });
		await unmount();
		expect(fake.calls.at(-1)).toBe("stop");
	});

	it("reports denial, failure with its message, and a list that does not decode", async () => {
		const fake = fakeNative();
		const { result } = await renderHook(() => useBonjour(true, fake.native));
		await fake.emit("onState", { state: "denied", message: "", code: -65570 });
		expect(result.current).toEqual({ kind: "denied" });
		await fake.emit("onState", { state: "browsing", message: "", code: 0 });
		expect(result.current).toEqual({ kind: "browsing", services: [] });
		await fake.emit("onState", { state: "failed", message: "", code: -65563 });
		expect(result.current).toEqual({ kind: "failed", message: "error -65563" });
		await fake.emit("onServices", { services: '[{"name":"box","txt":{}}]' });
		// A network change makes NWBrowser wait; what it found stays listed meanwhile.
		await fake.emit("onState", { state: "failed", message: "network changed", code: -65569 });
		expect(result.current).toEqual({ kind: "browsing", services: [{ name: "box", txt: {} }] });
		await fake.emit("onServices", { services: "nope" });
		expect(result.current.kind).toBe("failed");
	});
});
