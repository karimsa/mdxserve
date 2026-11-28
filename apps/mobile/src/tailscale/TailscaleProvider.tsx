import {
	createContext,
	use,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
	type ReactNode,
} from "react";
import {
	keyHint,
	listTailnetDevices,
	parseApiKey,
	type DeviceListResult,
	type FetchLike,
} from "./api";
import type { SecretStore } from "./key-store";

/**
 * Whether the app has a Tailscale API key. Only the key's last four characters (`hint`) ever
 * leave this file; the key itself stays in a ref and in the keychain.
 */
export type TailscaleStatus =
	| { kind: "loading" }
	/** No key saved: "Not connected". */
	| { kind: "none" }
	/** A key is saved and Tailscale has not refused it. `deviceCount` once a list has arrived. */
	| { kind: "connected"; hint: string; deviceCount: number | undefined }
	/** Tailscale refused the saved key: it expired, was revoked, or was mistyped. */
	| { kind: "rejected"; hint: string };

export type KeyChangeResult = { kind: "ok" } | { kind: "error"; message: string };

interface TailscaleApi {
	status: TailscaleStatus;
	/** Bumped whenever the key changes, so a cached device list is asked for again. */
	generation: number;
	/** Check `input` against the Tailscale API and save it only when Tailscale accepts it. */
	save(input: string): Promise<KeyChangeResult>;
	remove(): Promise<KeyChangeResult>;
	/** The tailnet's devices with the saved key; `no-key` without one. Never rejects. */
	listDevices(): Promise<DeviceListResult | { kind: "no-key" }>;
}

const TailscaleContext = createContext<TailscaleApi | null>(null);

export function useTailscale(): TailscaleApi {
	const api = use(TailscaleContext);
	if (api === null) throw new Error("useTailscale needs a TailscaleProvider");
	return api;
}

/** Why a key was not saved, in words that never quote the key or Tailscale's answer. */
function refusal(result: Exclude<DeviceListResult, { kind: "ok" }>): string {
	switch (result.kind) {
		case "rejected":
			return "Tailscale did not accept this key. Check that you copied all of it and that it has not expired.";
		case "busy":
			return "Tailscale is busy. Try again in a minute.";
		case "failed":
			return result.message;
	}
}

/**
 * The reader's Tailscale API key: read from `store` (the keychain) once, checked against
 * Tailscale before it is saved, and sent nowhere but the Tailscale API.
 */
export function TailscaleProvider({
	store,
	fetchFn,
	children,
}: {
	store: SecretStore;
	fetchFn?: FetchLike;
	children: ReactNode;
}) {
	const key = useRef<string | null>(null);
	const [status, setStatus] = useState<TailscaleStatus>({ kind: "loading" });
	const [generation, setGeneration] = useState(0);

	useEffect(() => {
		let cancelled = false;
		void store
			.get()
			.catch(() => null)
			.then((stored) => {
				if (cancelled) return;
				const saved = typeof stored === "string" && stored.length > 0 ? stored : null;
				key.current = saved;
				setStatus(
					saved === null
						? { kind: "none" }
						: { kind: "connected", hint: keyHint(saved), deviceCount: undefined },
				);
			});
		return () => {
			cancelled = true;
		};
	}, [store]);

	const listDevices = useCallback(async (): Promise<DeviceListResult | { kind: "no-key" }> => {
		const apiKey = key.current;
		if (apiKey === null) return { kind: "no-key" };
		const result = await listTailnetDevices(apiKey, fetchFn);
		// A key changed while the list was on its way says nothing about the new one.
		if (key.current !== apiKey) return result;
		if (result.kind === "rejected") setStatus({ kind: "rejected", hint: keyHint(apiKey) });
		if (result.kind === "ok") {
			setStatus({ kind: "connected", hint: keyHint(apiKey), deviceCount: result.devices.length });
		}
		return result;
	}, [fetchFn]);

	const save = useCallback(
		async (input: string): Promise<KeyChangeResult> => {
			const parsed = parseApiKey(input);
			if (parsed.kind !== "ok") return parsed;
			const checked = await listTailnetDevices(parsed.apiKey, fetchFn);
			if (checked.kind !== "ok") return { kind: "error", message: refusal(checked) };
			try {
				await store.set(parsed.apiKey);
			} catch {
				return { kind: "error", message: "The key could not be saved in this phone's keychain." };
			}
			key.current = parsed.apiKey;
			setStatus({
				kind: "connected",
				hint: keyHint(parsed.apiKey),
				deviceCount: checked.devices.length,
			});
			setGeneration((count) => count + 1);
			return { kind: "ok" };
		},
		[fetchFn, store],
	);

	const remove = useCallback(async (): Promise<KeyChangeResult> => {
		try {
			await store.remove();
		} catch {
			return { kind: "error", message: "The key could not be removed from this phone's keychain." };
		}
		key.current = null;
		setStatus({ kind: "none" });
		setGeneration((count) => count + 1);
		return { kind: "ok" };
	}, [store]);

	const api = useMemo<TailscaleApi>(
		() => ({ status, generation, save, remove, listDevices }),
		[status, generation, save, remove, listDevices],
	);
	return <TailscaleContext value={api}>{children}</TailscaleContext>;
}
