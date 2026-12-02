import { AuthService } from "../../src/auth/service.js";
import { generateSigningKey, type SigningKey } from "../../src/auth/jwt.js";
import { hashSecret } from "../../src/auth/secrets.js";
import type { SigningKeyStore } from "../../src/auth/key-store.js";
import type { PairedDeviceStore } from "../../src/auth/paired-device-file.js";
import type { PairedDevice } from "../../src/auth/paired-devices.js";

/** A key store in memory. `failure` makes every call `unavailable` with that message. */
export function memoryKeyStore(
	options: { location?: string; secrets?: Record<string, string>; failure?: string } = {},
): SigningKeyStore & { secrets: Map<string, string>; saves: number } {
	const secrets = new Map(Object.entries(options.secrets ?? {}));
	const unavailable = () => ({ kind: "unavailable" as const, message: options.failure ?? "" });
	const store = {
		location: options.location ?? "memory",
		secrets,
		saves: 0,
		async load(account: string) {
			if (options.failure !== undefined) return unavailable();
			const secret = secrets.get(account);
			return secret === undefined ? { kind: "absent" as const } : { kind: "ok" as const, secret };
		},
		async save(account: string, secret: string, saveOptions: { replace?: boolean } = {}) {
			if (options.failure !== undefined) return unavailable();
			if (!saveOptions.replace && secrets.has(account)) {
				return { kind: "unavailable" as const, message: "already exists" };
			}
			secrets.set(account, secret);
			store.saves += 1;
			return { kind: "ok" as const };
		},
		async remove(account: string) {
			if (options.failure !== undefined) return unavailable();
			secrets.delete(account);
			return { kind: "ok" as const };
		},
	};
	return store;
}

/** A paired device store in memory, keyed by key id. */
export function memoryPairedDeviceStore(): PairedDeviceStore & {
	lists: Map<string, PairedDevice[]>;
} {
	const lists = new Map<string, PairedDevice[]>();
	return {
		lists,
		load: (kid) => structuredClone(lists.get(kid) ?? []),
		save: (kid, pairedDevices) => {
			lists.set(kid, structuredClone([...pairedDevices]));
		},
		removeAll: () => lists.clear(),
	};
}

/** A clock in seconds that a test moves by hand. */
export interface TestClock {
	now: () => number;
	advance: (seconds: number) => void;
}

export function testClock(start = 1_800_000_000): TestClock {
	let current = start;
	return {
		now: () => current,
		advance: (seconds) => {
			current += seconds;
		},
	};
}

/** The CLI credential `testAuth` accepts. */
export const TEST_CLI_CREDENTIAL = "TestCliCredentialTestCliCredentialTestCliCredential0000";

/** An `AuthService` with a fresh key, memory stores and a hand-moved clock. */
export function testAuth(
	options: { key?: SigningKey; clock?: TestClock; pairedDevices?: PairedDeviceStore } = {},
) {
	const key = options.key ?? generateSigningKey();
	const clock = options.clock ?? testClock();
	const pairedDevices = options.pairedDevices ?? memoryPairedDeviceStore();
	const persisted: SigningKey[] = [];
	const auth = new AuthService({
		key,
		pairedDevices,
		persistKey: async (next) => {
			persisted.push(next);
			return { kind: "ok" };
		},
		now: clock.now,
		cliCredentialHash: hashSecret(TEST_CLI_CREDENTIAL),
	});
	return { auth, key, clock, pairedDevices, persisted };
}

/** Pair a device: create a pairing and redeem it, returning the device's own tokens. */
export async function pairDevice(auth: AuthService, transport: "cookie" | "body" = "body") {
	const pairing = auth.createPairing("Test device");
	if (pairing.kind !== "ok") throw new Error("pairing refused");
	const redeemed = await auth.redeem({
		code: pairing.code,
		from: "100.64.0.9",
		transport,
	});
	if (redeemed.kind !== "ok") throw new Error(`redeem refused: ${redeemed.kind}`);
	return { pairing, redeemed };
}
