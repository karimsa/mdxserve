import { describe, expect, it } from "vitest";
import { assert, asyncProperty, constantFrom } from "fast-check";
import { keyFileName, openAuth, parseAuthMode, rotateOffline } from "../../src/auth/open.js";
import { encodeSecret, generateSigningKey } from "../../src/auth/jwt.js";
import { memoryKeyStore, memoryPairedDeviceStore, pairDevice } from "../helpers/auth.js";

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
		stores: setup.stores,
		pairedDevices: memoryPairedDeviceStore(),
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
			stores: setup.stores,
			pairedDevices: memoryPairedDeviceStore(),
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
			stores: setup.stores,
			pairedDevices: memoryPairedDeviceStore(),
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
			stores: setup.stores,
			pairedDevices: memoryPairedDeviceStore(),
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

it("keeps each mode's key under its own account and file", async () => {
	const { stores: used } = stores("absent", "absent");
	const pairedDevices = memoryPairedDeviceStore();
	const code = await openAuth({
		mode: "code",
		serverId: ID,
		platform: "darwin",
		env: {},
		stores: used,
		pairedDevices,
	});
	const openResult = await openAuth({
		mode: "open",
		serverId: ID,
		platform: "darwin",
		env: {},
		stores: used,
		pairedDevices,
	});
	if (code.kind !== "ok" || openResult.kind !== "ok") throw new Error();
	expect([...used.keychain.secrets.keys()].sort()).toEqual([ID, `${ID}-open`].sort());
	expect(code.auth.mode).toBe("code");
	expect(openResult.auth.mode).toBe("open");
	expect(code.auth.keyId()).not.toBe(openResult.auth.keyId());
	expect(keyFileName("code")).toBe("auth-key");
	expect(keyFileName("open")).toBe("auth-key-open");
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
			stores: setup.stores,
			pairedDevices: memoryPairedDeviceStore(),
		});
		if (result.kind !== "ok") throw new Error();
		const rotated = await result.auth.rotateKey();
		expect(rotated.kind).toBe("ok");
		if (rotated.kind === "ok") expect(setup.stores.file.secrets.get(ID)).toContain(rotated.keyId);
	});

	it("rotates with no server: a new key for each mode, the old ones and every paired device list gone", async () => {
		const setup = stores("present", "present");
		setup.stores.keychain.secrets.set(`${ID}-open`, encodeSecret(generateSigningKey()));
		const pairedDevices = memoryPairedDeviceStore();
		pairedDevices.save("oldkid00", []);
		const rotated = await rotateOffline({
			serverId: ID,
			platform: "darwin",
			env: {},
			stores: () => setup.stores,
			pairedDevices,
		});
		if (rotated.kind !== "ok") throw new Error();
		expect(setup.stores.keychain.secrets.get(ID)).toContain(rotated.keyIds.code);
		expect(setup.stores.keychain.secrets.get(`${ID}-open`)).toContain(rotated.keyIds.open);
		expect(rotated.keyIds.code).not.toBe(rotated.keyIds.open);
		expect(setup.stores.file.secrets.size).toBe(0);
		expect(pairedDevices.lists.size).toBe(0);
	});
});
