import { describe, expect, it } from "vitest";
import { assert, asyncProperty, constantFrom } from "fast-check";
import { keyFileName, openAuth, parseAuthMode, rotateOffline } from "../../src/auth/open.js";
import { encodeSecret, generateSigningKey } from "../../src/auth/jwt.js";
import {
	memoryAuthModeRecord,
	memoryKeyStore,
	memoryPairedDeviceStore,
	pairDevice,
} from "../helpers/auth.js";

const ID = "5b0c7a4e-2f1d-4c8b-9a3e-6d2f1b0c7a4e";
const FILE = "/home/me/.mdxserve/auth-key";

type State = "present" | "absent" | "fails";

function stores(keychain: State, file: State) {
	const keychainKey = generateSigningKey();
	const fileKey = generateSigningKey();
	return {
		keychainKey,
		fileKey,
		stores: {
			keychain: memoryKeyStore({
				location: "macOS keychain",
				secrets: keychain === "present" ? { [ID]: encodeSecret(keychainKey) } : {},
				failure: keychain === "fails" ? "User interaction is not allowed. (exit 36)" : undefined,
			}),
			file: memoryKeyStore({
				location: FILE,
				secrets: file === "present" ? { [ID]: encodeSecret(fileKey) } : {},
				failure:
					file === "fails"
						? `the signing key file ${FILE} can be read by other users (mode 0644), so it is not used.`
						: undefined,
			}),
		},
	};
}

async function open(
	keychain: State,
	file: State,
	platform: NodeJS.Platform = "darwin",
	env: NodeJS.ProcessEnv = {},
) {
	const setup = stores(keychain, file);
	const result = await openAuth({
		mode: "code",
		serverId: ID,
		platform,
		env,
		stores: () => setup.stores,
		pairedDevices: memoryPairedDeviceStore(),
		authModeRecord: memoryAuthModeRecord(),
	});
	return { ...setup, result };
}

const K6 = "mdxserve: warning: the macOS keychain could not be used";

describe("which store holds the key", () => {
	it("rows 1 and 2: off macOS the file's key, or a new one saved to the file, with no warning", async () => {
		for (const file of ["present", "absent"] as const) {
			const { result, fileKey, stores: used } = await open("fails", file, "linux");
			if (result.kind !== "ok") throw new Error(result.kind);
			expect(result.location).toBe(FILE);
			expect(result.warnings).toEqual([]);
			if (file === "present") expect(result.auth.keyId()).toBe(fileKey.kid);
			else expect(used.file.secrets.has(ID)).toBe(true);
		}
	});

	it("row 3: the keychain's key", async () => {
		const { result, keychainKey } = await open("present", "absent");
		if (result.kind !== "ok") throw new Error();
		expect(result.auth.keyId()).toBe(keychainKey.kid);
		expect(result.location).toBe("macOS keychain");
		expect(result.warnings).toEqual([]);
	});

	it("row 4: a new key in the keychain, nothing in the file", async () => {
		const { result, stores: used } = await open("absent", "absent");
		if (result.kind !== "ok") throw new Error();
		expect(used.keychain.secrets.has(ID)).toBe(true);
		expect(used.file.secrets.size).toBe(0);
		expect(result.warnings).toEqual([]);
	});

	it("row 5: the keychain wins, the file is left alone and named", async () => {
		const { result, keychainKey, stores: used } = await open("present", "present");
		if (result.kind !== "ok") throw new Error();
		expect(result.auth.keyId()).toBe(keychainKey.kid);
		expect(used.file.secrets.has(ID)).toBe(true);
		expect(result.warnings).toEqual([
			`mdxserve: a signing key file from a start without the keychain also exists at ${FILE} and is not used. Devices paired with it stay unpaired. Remove it with: rm ${FILE}`,
		]);
	});

	it("rows 6 to 8: the file's key, or a new file key, with the K6 warning; nothing is copied", async () => {
		for (const [keychain, file] of [
			["absent", "present"],
			["fails", "present"],
			["fails", "absent"],
		] as const) {
			const { result, fileKey, stores: used } = await open(keychain, file);
			if (result.kind !== "ok") throw new Error(`${keychain}/${file}`);
			expect(result.location).toBe(FILE);
			expect(result.warnings).toHaveLength(1);
			expect(result.warnings[0]).toContain(K6);
			expect(result.warnings[0]).toContain(`  is in a file: ${FILE}`);
			if (file === "present") expect(result.auth.keyId()).toBe(fileKey.kid);
			expect(used.keychain.secrets.size).toBe(0);
		}
	});

	it("falls back to the file when the keychain reads absent but refuses the write (a sandbox)", async () => {
		const setup = stores("absent", "absent");
		setup.stores.keychain.save = async () => ({
			kind: "unavailable",
			message: "Unable to obtain authorization (exit 152)",
		});
		const result = await openAuth({
			mode: "code",
			serverId: ID,
			platform: "darwin",
			env: {},
			stores: () => setup.stores,
			pairedDevices: memoryPairedDeviceStore(),
			authModeRecord: memoryAuthModeRecord(),
		});
		if (result.kind !== "ok") throw new Error();
		expect(result.location).toBe(FILE);
		expect(result.warnings[0]).toContain("Unable to obtain authorization");
	});

	it("never overwrites a keychain item it read as absent", async () => {
		const setup = stores("absent", "absent");
		setup.stores.keychain.secrets.set(ID, "hidden");
		const load = setup.stores.keychain.load;
		setup.stores.keychain.load = async () => ({ kind: "absent" });
		await openAuth({
			mode: "code",
			serverId: ID,
			platform: "darwin",
			env: {},
			stores: () => setup.stores,
			pairedDevices: memoryPairedDeviceStore(),
			authModeRecord: memoryAuthModeRecord(),
		});
		setup.stores.keychain.load = load;
		expect(setup.stores.keychain.secrets.get(ID)).toBe("hidden");
	});

	it("row 9: neither store can hold the key: one message with the cause (K9)", async () => {
		const { result } = await open("fails", "fails");
		expect(result.kind).toBe("error");
		if (result.kind !== "error") return;
		expect(result.message).toContain(FILE);
		const refused = await open("absent", "fails");
		expect(refused.result.kind).toBe("error");
	});

	it("MDXSERVE_KEY_STORE forces one store and never falls back", async () => {
		const forcedFile = await open("present", "absent", "darwin", { MDXSERVE_KEY_STORE: "file" });
		if (forcedFile.result.kind !== "ok") throw new Error();
		expect(forcedFile.result.location).toBe(FILE);
		expect(forcedFile.result.warnings).toEqual([]);
		const forcedKeychain = await open("fails", "present", "darwin", {
			MDXSERVE_KEY_STORE: "keychain",
		});
		expect(forcedKeychain.result.kind).toBe("error");
		expect(
			(await open("present", "present", "darwin", { MDXSERVE_KEY_STORE: "disk" })).result.kind,
		).toBe("error");
	});

	it("a corrupt stored secret is an error, never replaced", async () => {
		const setup = stores("absent", "absent");
		setup.stores.file.secrets.set(ID, "v1.garbage");
		const result = await openAuth({
			mode: "code",
			serverId: ID,
			platform: "linux",
			env: {},
			stores: () => setup.stores,
			pairedDevices: memoryPairedDeviceStore(),
			authModeRecord: memoryAuthModeRecord(),
		});
		expect(result.kind).toBe("error");
		expect(setup.stores.file.secrets.get(ID)).toBe("v1.garbage");
	});

	it("for any pair of store states returns a key from exactly one store or an error, and creates at most one key", async () => {
		const states = constantFrom<State>("present", "absent", "fails");
		await assert(
			asyncProperty(
				states,
				states,
				constantFrom<NodeJS.Platform>("darwin", "linux"),
				async (keychain, file, platform) => {
					const effectiveKeychain = platform === "linux" ? "fails" : keychain;
					const {
						result,
						stores: used,
						keychainKey,
						fileKey,
					} = await open(effectiveKeychain, file, platform);
					expect(used.keychain.saves + used.file.saves).toBeLessThanOrEqual(1);
					if (result.kind !== "ok") return;
					const kid = result.auth.keyId();
					const fromKeychain = kid === keychainKey.kid && effectiveKeychain === "present";
					const fromFile = kid === fileKey.kid && file === "present";
					const created = used.keychain.saves + used.file.saves === 1;
					expect([fromKeychain, fromFile, created].filter(Boolean)).toHaveLength(1);
				},
			),
		);
	});
});

it("keeps each mode's key under its own account and file, and only the current mode's", async () => {
	const { stores: used } = stores("absent", "absent");
	const pairedDevices = memoryPairedDeviceStore();
	const authModeRecord = memoryAuthModeRecord();
	const options = {
		serverId: ID,
		platform: "darwin" as const,
		env: {},
		stores: () => used,
		pairedDevices,
		authModeRecord,
	};
	const code = await openAuth({ ...options, mode: "code" });
	if (code.kind !== "ok") throw new Error();
	expect([...used.keychain.secrets.keys()]).toEqual([ID]);
	const openResult = await openAuth({ ...options, mode: "open" });
	if (openResult.kind !== "ok") throw new Error();
	expect([...used.keychain.secrets.keys()]).toEqual([`${ID}-open`]);
	expect(code.auth.mode).toBe("code");
	expect(openResult.auth.mode).toBe("open");
	expect(code.auth.keyId()).not.toBe(openResult.auth.keyId());
	expect(keyFileName("code")).toBe("auth-key");
	expect(keyFileName("open")).toBe("auth-key-open");
});

describe("only the current mode's key", () => {
	function startIn(
		mode: "code" | "open",
		used: ReturnType<typeof stores>["stores"],
		pairedDevices: ReturnType<typeof memoryPairedDeviceStore>,
		authModeRecord = memoryAuthModeRecord(),
		platform: NodeJS.Platform = "darwin",
	) {
		return openAuth({
			mode,
			serverId: ID,
			platform,
			env: {},
			stores: () => used,
			pairedDevices,
			authModeRecord,
		});
	}

	it("code, open, code: the first run's token is refused in the last, and its list is gone", async () => {
		const { stores: used } = stores("absent", "absent");
		const pairedDevices = memoryPairedDeviceStore();
		const first = await startIn("code", used, pairedDevices);
		if (first.kind !== "ok") throw new Error();
		const { redeemed } = await pairDevice(first.auth);
		const token = redeemed.authToken;
		const firstKeyId = first.auth.keyId();
		expect(pairedDevices.lists.has(firstKeyId)).toBe(true);
		const second = await startIn("open", used, pairedDevices);
		if (second.kind !== "ok") throw new Error();
		expect(pairedDevices.lists.has(firstKeyId)).toBe(false);
		const third = await startIn("code", used, pairedDevices);
		if (third.kind !== "ok") throw new Error();
		expect(third.auth.keyId()).not.toBe(firstKeyId);
		expect(third.auth.list()).toEqual([]);
		const caller = await third.auth.authenticate({ token, via: "header" }, { sameMachine: false });
		expect(caller.kind).toBe("anonymous");
	});

	it("also deletes the other mode's key file", async () => {
		const { stores: used } = stores("absent", "absent");
		used.file.secrets.set(`${ID}-open`, encodeSecret(generateSigningKey()));
		const result = await startIn("code", used, memoryPairedDeviceStore());
		if (result.kind !== "ok") throw new Error();
		expect(used.file.secrets.has(`${ID}-open`)).toBe(false);
	});

	it("a restart in the same mode keeps the key and its pairings", async () => {
		const { stores: used } = stores("absent", "absent");
		const pairedDevices = memoryPairedDeviceStore();
		const first = await startIn("code", used, pairedDevices);
		if (first.kind !== "ok") throw new Error();
		await pairDevice(first.auth);
		const again = await startIn("code", used, pairedDevices);
		if (again.kind !== "ok") throw new Error();
		expect(again.auth.keyId()).toBe(first.auth.keyId());
		expect(again.auth.list()).toHaveLength(1);
	});

	describe("the recorded mode", () => {
		const LOCKED = "User interaction is not allowed. (exit 36)";

		/** A `code` key kept in the keychain with one pairing, then the keychain locks. */
		async function lockedAfterCode() {
			const { stores: used } = stores("absent", "absent");
			const pairedDevices = memoryPairedDeviceStore();
			const authModeRecord = memoryAuthModeRecord();
			const first = await startIn("code", used, pairedDevices, authModeRecord);
			if (first.kind !== "ok") throw new Error();
			await pairDevice(first.auth);
			const keychainLoad = used.keychain.load;
			const unlocked = () => {
				used.keychain.load = keychainLoad;
			};
			used.keychain.load = async () => ({ kind: "unavailable", message: LOCKED });
			return { used, pairedDevices, authModeRecord, firstKeyId: first.auth.keyId(), unlocked };
		}

		it("writes the mode after a start", async () => {
			const { stores: used } = stores("absent", "absent");
			const authModeRecord = memoryAuthModeRecord();
			await startIn("code", used, memoryPairedDeviceStore(), authModeRecord);
			expect(authModeRecord.mode).toBe("code");
			expect(authModeRecord.saves).toBe(1);
		});

		it("does not write the mode when the start fails, and a failed write stops the start", async () => {
			const { stores: used } = stores("fails", "fails");
			const authModeRecord = memoryAuthModeRecord();
			expect((await startIn("code", used, memoryPairedDeviceStore(), authModeRecord)).kind).toBe(
				"error",
			);
			expect(authModeRecord.mode).toBeUndefined();
			const ok = stores("absent", "absent").stores;
			const result = await startIn(
				"code",
				ok,
				memoryPairedDeviceStore(),
				memoryAuthModeRecord({ failure: "disk full" }),
			);
			expect(result.kind).toBe("error");
			if (result.kind === "error") expect(result.message).toContain("disk full");
		});

		it("a restart in the same mode never touches the other mode's locked keychain", async () => {
			const { used, pairedDevices, authModeRecord, firstKeyId, unlocked } = await lockedAfterCode();
			unlocked();
			const load = used.keychain.load;
			used.keychain.load = async (account) =>
				account === `${ID}-open` ? { kind: "unavailable", message: LOCKED } : load(account);
			const again = await startIn("code", used, pairedDevices, authModeRecord);
			if (again.kind !== "ok") throw new Error();
			expect(again.auth.keyId()).toBe(firstKeyId);
			expect(again.auth.list()).toHaveLength(1);
		});

		it("a mode change with the old mode's keychain locked fails on macOS and leaves everything", async () => {
			const { used, pairedDevices, authModeRecord, firstKeyId, unlocked } = await lockedAfterCode();
			const result = await startIn("open", used, pairedDevices, authModeRecord);
			expect(result.kind).toBe("error");
			if (result.kind === "error") {
				expect(result.message).toContain("macOS keychain");
				expect(result.message).toContain(LOCKED);
				expect(result.message).toContain("auth mode code again");
			}
			expect(authModeRecord.mode).toBe("code");
			expect(pairedDevices.lists.has(firstKeyId)).toBe(true);
			unlocked();
			expect(used.keychain.secrets.has(ID)).toBe(true);
			expect(used.keychain.secrets.has(`${ID}-open`)).toBe(false);
		});

		it("a mode change with the old mode's keychain locked starts on linux, which has no keychain", async () => {
			const { used, pairedDevices, authModeRecord } = await lockedAfterCode();
			const result = await startIn("open", used, pairedDevices, authModeRecord, "linux");
			if (result.kind !== "ok") throw new Error();
			expect(authModeRecord.mode).toBe("open");
		});

		it("a mode change with the stores readable discards the old mode's key and pairings", async () => {
			const { used, pairedDevices, authModeRecord, firstKeyId, unlocked } = await lockedAfterCode();
			unlocked();
			const result = await startIn("open", used, pairedDevices, authModeRecord);
			if (result.kind !== "ok") throw new Error();
			expect(used.keychain.secrets.has(ID)).toBe(false);
			expect(pairedDevices.lists.has(firstKeyId)).toBe(false);
			expect(authModeRecord.mode).toBe("open");
		});

		it("a mode change with the old mode's key file unreadable fails on every platform", async () => {
			const { stores: used } = stores("absent", "absent");
			const authModeRecord = memoryAuthModeRecord({ mode: "open" });
			used.file.load = async (account) =>
				account === `${ID}-open`
					? { kind: "unavailable", message: "mode 0644" }
					: { kind: "absent" };
			const result = await startIn(
				"code",
				used,
				memoryPairedDeviceStore(),
				authModeRecord,
				"linux",
			);
			expect(result.kind).toBe("error");
		});

		it("no record, a locked keychain and no other pairings (a fresh home) starts", async () => {
			const { stores: used } = stores("absent", "absent");
			used.keychain.load = async () => ({ kind: "unavailable", message: LOCKED });
			const result = await startIn("code", used, memoryPairedDeviceStore());
			if (result.kind !== "ok") throw new Error();
			expect(result.warnings[0]).toContain("is in a file");
		});

		it("no record, a locked keychain and a list of another key (an old mode ran) fails on macOS only", async () => {
			const { stores: used } = stores("absent", "absent");
			// The current key is in the file, so its list is known; the other mode's keychain is locked.
			used.file.secrets.set(ID, encodeSecret(generateSigningKey()));
			used.keychain.load = async (account) =>
				account === `${ID}-open` ? { kind: "unavailable", message: LOCKED } : { kind: "absent" };
			const pairedDevices = memoryPairedDeviceStore();
			pairedDevices.save("someoldkey", []);
			const refused = await startIn("code", used, pairedDevices);
			expect(refused.kind).toBe("error");
			const linux = await startIn("code", used, pairedDevices, memoryAuthModeRecord(), "linux");
			expect(linux.kind).toBe("ok");
		});

		it("no record and the current key itself locked in the keychain: its list is no evidence, and it starts", async () => {
			const { stores: used } = stores("absent", "absent");
			used.keychain.load = async () => ({ kind: "unavailable", message: LOCKED });
			const pairedDevices = memoryPairedDeviceStore();
			pairedDevices.save("keyinthelockedkeychain", []);
			const result = await startIn("code", used, pairedDevices);
			expect(result.kind).toBe("ok");
		});

		it("no record, a locked keychain and only the current key's list (an upgrade restart) starts", async () => {
			const { stores: used } = stores("absent", "absent");
			const current = generateSigningKey();
			used.file.secrets.set(ID, encodeSecret(current));
			used.keychain.load = async () => ({ kind: "unavailable", message: LOCKED });
			const pairedDevices = memoryPairedDeviceStore();
			pairedDevices.save(current.kid, []);
			const result = await startIn("code", used, pairedDevices);
			if (result.kind !== "ok") throw new Error();
			expect(result.auth.keyId()).toBe(current.kid);
			expect(pairedDevices.lists.has(current.kid)).toBe(true);
		});
	});

	it("fails to start when the other mode's key cannot be deleted", async () => {
		const { stores: used } = stores("absent", "absent");
		used.keychain.secrets.set(`${ID}-open`, encodeSecret(generateSigningKey()));
		used.keychain.remove = async () => ({ kind: "unavailable", message: "denied" });
		const result = await startIn("code", used, memoryPairedDeviceStore());
		expect(result.kind).toBe("error");
		if (result.kind === "error") expect(result.message).toContain("could not be deleted (denied)");
		expect(used.keychain.secrets.has(`${ID}-open`)).toBe(true);
	});
});

it("parses --auth: only code and open, and an absent one is open", () => {
	expect(parseAuthMode(undefined)).toEqual({ kind: "ok", mode: "open" });
	expect(parseAuthMode("code")).toEqual({ kind: "ok", mode: "code" });
	expect(parseAuthMode("open")).toEqual({ kind: "ok", mode: "open" });
	for (const value of ["none", "jwt", "JWT", "Open", ""]) {
		expect(parseAuthMode(value)).toEqual({
			kind: "error",
			message: `unknown auth mode "${value}": use code or open`,
		});
	}
});

describe("rotation", () => {
	it("keeps the new key in the keychain when it answers and deletes the file's", async () => {
		const { result, stores: used, fileKey } = await open("absent", "present");
		if (result.kind !== "ok") throw new Error();
		expect(result.auth.keyId()).toBe(fileKey.kid);
		await pairDevice(result.auth);
		const rotated = await result.auth.rotateKey();
		if (rotated.kind !== "ok") throw new Error();
		expect(used.file.secrets.size).toBe(0);
		expect(used.keychain.secrets.get(ID)).toMatch(
			new RegExp(`^v1\\.${rotated.keyId.replace(/[-]/g, "\\-")}\\.`),
		);
		expect(result.auth.list()).toEqual([]);
	});

	it("refuses to rotate on a Mac whose keychain holds the old key but cannot remove it now", async () => {
		// Started on the keychain's key, then rotated over SSH: the keychain answers nothing.
		const { result, stores: used, keychainKey } = await open("present", "absent");
		if (result.kind !== "ok") throw new Error();
		const keychain = used.keychain;
		keychain.load = async () => ({
			kind: "unavailable",
			message: "User interaction is not allowed. (exit 36)",
		});
		keychain.remove = async () => ({
			kind: "unavailable",
			message: "User interaction is not allowed. (exit 36)",
		});
		const rotated = await result.auth.rotateKey();
		expect(rotated.kind).toBe("unavailable");
		expect(result.auth.keyId()).toBe(keychainKey.kid);
		// Nothing was written that a later start could prefer or lose to.
		expect(used.file.secrets.size).toBe(0);
		expect(keychain.secrets.size).toBe(1);
	});

	it("rotates off macOS, where there is no keychain to clean", async () => {
		const setup = stores("fails", "present");
		const result = await openAuth({
			mode: "code",
			serverId: ID,
			platform: "linux",
			env: {},
			stores: () => setup.stores,
			pairedDevices: memoryPairedDeviceStore(),
			authModeRecord: memoryAuthModeRecord(),
		});
		if (result.kind !== "ok") throw new Error();
		const rotated = await result.auth.rotateKey();
		expect(rotated.kind).toBe("ok");
		if (rotated.kind === "ok") expect(setup.stores.file.secrets.get(ID)).toContain(rotated.keyId);
	});

	it("rotates with no server: the one key that exists, and its paired device list gone", async () => {
		const setup = stores("present", "absent");
		const pairedDevices = memoryPairedDeviceStore();
		pairedDevices.save(setup.keychainKey.kid, []);
		pairedDevices.save("otherkid", []);
		const rotated = await rotateOffline({
			serverId: ID,
			platform: "darwin",
			env: {},
			stores: () => setup.stores,
			pairedDevices,
		});
		if (rotated.kind !== "ok") throw new Error();
		expect(rotated.rotated).toHaveLength(1);
		expect(rotated.rotated[0]?.mode).toBe("code");
		expect(setup.stores.keychain.secrets.get(ID)).toContain(rotated.rotated[0]?.keyId);
		expect([...setup.stores.keychain.secrets.keys()]).toEqual([ID]);
		expect([...pairedDevices.lists.keys()]).toEqual(["otherkid"]);
	});

	it("rotates the open key under its own account", async () => {
		const setup = stores("absent", "absent");
		const old = generateSigningKey();
		setup.stores.keychain.secrets.set(`${ID}-open`, encodeSecret(old));
		const rotated = await rotateOffline({
			serverId: ID,
			platform: "darwin",
			env: {},
			stores: () => setup.stores,
			pairedDevices: memoryPairedDeviceStore(),
		});
		if (rotated.kind !== "ok") throw new Error();
		expect(rotated.rotated.map((entry) => entry.mode)).toEqual(["open"]);
		expect(setup.stores.keychain.secrets.get(`${ID}-open`)).not.toContain(old.kid);
		expect(setup.stores.keychain.secrets.has(ID)).toBe(false);
	});

	it("rotates nothing when no key exists", async () => {
		const setup = stores("absent", "absent");
		const rotated = await rotateOffline({
			serverId: ID,
			platform: "darwin",
			env: {},
			stores: () => setup.stores,
			pairedDevices: memoryPairedDeviceStore(),
		});
		expect(rotated).toEqual({ kind: "ok", rotated: [] });
		expect(setup.stores.keychain.secrets.size + setup.stores.file.secrets.size).toBe(0);
	});

	it("rotates nothing, and says so, when a store that may hold the key cannot be read", async () => {
		const setup = stores("fails", "absent");
		const rotated = await rotateOffline({
			serverId: ID,
			platform: "darwin",
			env: {},
			stores: () => setup.stores,
			pairedDevices: memoryPairedDeviceStore(),
		});
		expect(rotated.kind).toBe("error");
		if (rotated.kind === "error") expect(rotated.message).toContain("nothing was rotated");
		expect(setup.stores.file.secrets.size).toBe(0);
	});

	it("rotates a key held only by the store the override does not pick", async () => {
		const setup = stores("present", "absent");
		const pairedDevices = memoryPairedDeviceStore();
		pairedDevices.save(setup.keychainKey.kid, []);
		const rotated = await rotateOffline({
			serverId: ID,
			platform: "darwin",
			env: { MDXSERVE_KEY_STORE: "file" },
			stores: () => setup.stores,
			pairedDevices,
		});
		if (rotated.kind !== "ok") throw new Error(rotated.message);
		expect(rotated.rotated.map((entry) => entry.mode)).toEqual(["code"]);
		expect(setup.stores.keychain.secrets.has(ID)).toBe(false);
		expect(setup.stores.file.secrets.has(ID)).toBe(true);
		expect(pairedDevices.kids()).not.toContain(setup.keychainKey.kid);
	});

	it("skips the keychain off macOS, where it holds no key", async () => {
		const setup = stores("fails", "absent");
		const rotated = await rotateOffline({
			serverId: ID,
			platform: "linux",
			env: {},
			stores: () => setup.stores,
			pairedDevices: memoryPairedDeviceStore(),
		});
		expect(rotated).toEqual({ kind: "ok", rotated: [] });
	});
});
