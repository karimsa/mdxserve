import type { AuthMode } from "@mdxserve/shared/auth-mode";
import { AuthService, type Caller, type Credential } from "../../src/auth/service.js";
import { generateSigningKey, type SigningKey } from "../../src/auth/jwt.js";
import { hashSecret } from "../../src/auth/secrets.js";
import type { SigningKeyStore } from "../../src/auth/key-store.js";
import type { AuthModeRecord } from "../../src/auth/auth-mode-file.js";
import type { PairedDeviceStore } from "../../src/auth/paired-device-file.js";
import { CliCredentials } from "../../src/servers/cli-credentials.js";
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
		remove: (kid) => {
			lists.delete(kid);
		},
		kids: () => [...lists.keys()],
	};
}

/** An auth mode record in memory; `failure` makes saving fail with that message. */
export function memoryAuthModeRecord(
	options: { mode?: AuthMode; failure?: string } = {},
): AuthModeRecord & { mode: AuthMode | undefined; saves: number } {
	const record = {
		mode: options.mode,
		saves: 0,
		load: () => record.mode,
		save: (mode: AuthMode) => {
			if (options.failure !== undefined)
				return { kind: "unavailable" as const, message: options.failure };
			record.mode = mode;
			record.saves += 1;
			return { kind: "ok" as const };
		},
	};
	return record;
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
export const TEST_CLI_CREDENTIAL = "TestCliSecretTestCliSecretTestCliSecret0000";

/** An `AuthService` with a fresh key, memory stores and a hand-moved clock. */
export function testAuth(
	options: {
		mode?: AuthMode;
		key?: SigningKey;
		clock?: TestClock;
		pairedDevices?: PairedDeviceStore;
		log?: (line: string) => void;
	} = {},
) {
	const key = options.key ?? generateSigningKey();
	const clock = options.clock ?? testClock();
	const pairedDevices = options.pairedDevices ?? memoryPairedDeviceStore();
	const persisted: SigningKey[] = [];
	const auth = new AuthService({
		mode: options.mode ?? "code",
		log: options.log,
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

/** The paired-device caller of a test request that carries no credential. */
export const TEST_PAIRED_CALLER: Extract<Caller, { kind: "paired-device" }> = {
	kind: "paired-device",
	pairedDeviceId: "TestPairedDevice",
	via: "header",
	expiresAt: Number.MAX_SAFE_INTEGER,
	pairedDeviceExpiresAt: Number.MAX_SAFE_INTEGER,
};

/**
 * An `AuthService` for tests that are not about auth: a request with no credential is a paired
 * device, so a test can fetch from a server without pairing first. A request with a credential
 * is judged as the real service does.
 */
export function trustingAuth(mode: AuthMode = "code"): AuthService {
	class TrustingAuth extends AuthService {
		override async authenticate(
			credential: Credential,
			connection: { sameMachine: boolean },
		): Promise<Caller> {
			return credential === undefined
				? TEST_PAIRED_CALLER
				: super.authenticate(credential, connection);
		}
	}
	const { key, clock, pairedDevices } = {
		key: generateSigningKey(),
		clock: testClock(),
		pairedDevices: memoryPairedDeviceStore(),
	};
	return new TrustingAuth({
		mode,
		key,
		pairedDevices,
		persistKey: async () => ({ kind: "ok" }),
		now: clock.now,
		cliCredentialHash: hashSecret(TEST_CLI_CREDENTIAL),
	});
}

/** The CLI credentials a `RemoteClient` presents to a server built with `trustingAuth`. */
export function testCliCredentials(): CliCredentials {
	return new CliCredentials(async () => TEST_CLI_CREDENTIAL);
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
