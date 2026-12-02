import { AUTH_MODES, type AuthMode } from "@mdxserve/shared/auth-mode";
import { decodeSecret, encodeSecret, generateSigningKey, type SigningKey } from "./jwt.js";
import type { SigningKeyStore } from "./key-store.js";
import { AuthService } from "./service.js";
import type { PairedDeviceStore } from "./paired-device-file.js";

/** The two places a key can be kept. Tests pass memory stores; `startServer` the real ones. */
export interface KeyStores {
	keychain: SigningKeyStore;
	file: SigningKeyStore;
}

/** Parse `--auth`. */
export function parseAuthMode(
	value: string | undefined,
): { kind: "ok"; mode: AuthMode } | { kind: "error"; message: string } {
	if (value === undefined) return { kind: "ok", mode: "open" };
	const mode = AUTH_MODES.find((candidate) => candidate === value);
	if (mode) return { kind: "ok", mode };
	return { kind: "error", message: `unknown auth mode "${value}": use code or open` };
}

/** The keychain account of the signing key of `mode`: `code` keeps the one `jwt` had. */
function accountOf(mode: AuthMode, serverId: string): string {
	return mode === "open" ? `${serverId}-open` : serverId;
}

/** The file name of the signing key of `mode` in `MDXSERVE_HOME`. */
export function keyFileName(mode: AuthMode): string {
	return mode === "open" ? "auth-key-open" : "auth-key";
}

type Forced = "keychain" | "file" | undefined;

function forcedStore(
	env: NodeJS.ProcessEnv,
): { kind: "ok"; forced: Forced } | { kind: "error"; message: string } {
	const value = env.MDXSERVE_KEY_STORE;
	if (value === undefined || value === "") return { kind: "ok", forced: undefined };
	if (value === "keychain" || value === "file") return { kind: "ok", forced: value };
	return {
		kind: "error",
		message: `invalid MDXSERVE_KEY_STORE ${JSON.stringify(value)}; use keychain or file, or leave it unset`,
	};
}

function k6Warning(reason: string, file: string): string {
	return [
		`mdxserve: warning: the macOS keychain could not be used (${reason}), so the signing key`,
		`  is in a file: ${file}`,
		"  A file is easier to copy than a keychain item. Devices paired while the key was in the keychain",
		"  will not work with this key, and the other way round.",
		"  To use the keychain: start the server from a logged-in session with the login keychain unlocked.",
	].join("\n");
}

function leftoverFileWarning(file: string): string {
	return `mdxserve: a signing key file from a start without the keychain also exists at ${file} and is not used. Devices paired with it stay unpaired. Remove it with: rm ${file}`;
}

function k9Message(cause: string): string {
	return `${cause}\n  Neither the macOS keychain nor the key file can hold the signing key`;
}

type Picked =
	| { kind: "ok"; key: SigningKey; location: string; warnings: string[] }
	| { kind: "error"; message: string };

async function loadFrom(
	store: SigningKeyStore,
	account: string,
): Promise<
	{ kind: "ok"; key: SigningKey } | { kind: "absent" } | { kind: "unavailable"; message: string }
> {
	const loaded = await store.load(account);
	if (loaded.kind !== "ok") return loaded;
	const decoded = decodeSecret(loaded.secret);
	if (decoded.kind !== "ok")
		return { kind: "unavailable", message: `${decoded.message} (${store.location})` };
	return { kind: "ok", key: decoded.key };
}

async function createIn(
	store: SigningKeyStore,
	account: string,
): Promise<{ kind: "ok"; key: SigningKey } | { kind: "unavailable"; message: string }> {
	const key = generateSigningKey();
	const saved = await store.save(account, encodeSecret(key));
	return saved.kind === "ok" ? { kind: "ok", key } : saved;
}

/** One store, forced by `MDXSERVE_KEY_STORE`: its key, or a new one; a failure never falls back. */
async function pickForced(store: SigningKeyStore, account: string): Promise<Picked> {
	const loaded = await loadFrom(store, account);
	if (loaded.kind === "ok")
		return { kind: "ok", key: loaded.key, location: store.location, warnings: [] };
	if (loaded.kind === "unavailable") return { kind: "error", message: k9Message(loaded.message) };
	const created = await createIn(store, account);
	if (created.kind !== "ok") return { kind: "error", message: k9Message(created.message) };
	return { kind: "ok", key: created.key, location: store.location, warnings: [] };
}

/**
 * The store rule of "Which store holds the key": the keychain's key whenever it can be read;
 * else the file's; else a new key, in the keychain when it can be written, else in the file.
 * Nothing is copied between the stores. A Mac on the file warns (K6).
 */
async function pickAutomatic(
	stores: KeyStores,
	account: string,
	platform: NodeJS.Platform,
): Promise<Picked> {
	const mac = platform === "darwin";
	const fromKeychain = await loadFrom(stores.keychain, account);
	const fromFile = await loadFrom(stores.file, account);
	if (fromKeychain.kind === "ok") {
		const warnings = fromFile.kind === "absent" ? [] : [leftoverFileWarning(stores.file.location)];
		return { kind: "ok", key: fromKeychain.key, location: stores.keychain.location, warnings };
	}
	if (fromFile.kind === "unavailable")
		return { kind: "error", message: k9Message(fromFile.message) };
	let reason = fromKeychain.kind === "unavailable" ? fromKeychain.message : "it has no signing key";
	if (fromFile.kind === "ok") {
		return {
			kind: "ok",
			key: fromFile.key,
			location: stores.file.location,
			warnings: mac ? [k6Warning(reason, stores.file.location)] : [],
		};
	}
	if (fromKeychain.kind === "absent") {
		const created = await createIn(stores.keychain, account);
		if (created.kind === "ok")
			return { kind: "ok", key: created.key, location: stores.keychain.location, warnings: [] };
		// A sandbox can read an item it may not write, or report one that exists as absent: the
		// file takes the key, and the operator hears about it.
		reason = created.message;
	}
	const created = await createIn(stores.file, account);
	if (created.kind !== "ok") return { kind: "error", message: k9Message(created.message) };
	return {
		kind: "ok",
		key: created.key,
		location: stores.file.location,
		warnings: mac ? [k6Warning(reason, stores.file.location)] : [],
	};
}

/**
 * How `rotateKey` keeps a new key: in the store the rule picks now (the forced one, else the
 * keychain when it answers, else the file), replacing what is there, with the old key deleted
 * from the other store. On a Mac the keychain's old key goes first: if it cannot be deleted
 * (the keychain does not answer, over SSH), a later start would prefer it to the new file key,
 * so the rotation is refused and nothing changes.
 */
function keyPersister(
	stores: KeyStores,
	account: string,
	forced: Forced,
	platform: NodeJS.Platform,
) {
	return async (
		key: SigningKey,
	): Promise<{ kind: "ok" } | { kind: "unavailable"; message: string }> => {
		let target: SigningKeyStore;
		if (forced === "keychain") target = stores.keychain;
		else if (forced === "file") target = stores.file;
		else
			target =
				(await stores.keychain.load(account)).kind === "unavailable"
					? stores.file
					: stores.keychain;
		if (target === stores.file && platform === "darwin") {
			const removed = await stores.keychain.remove(account);
			if (removed.kind !== "ok") {
				return {
					kind: "unavailable",
					message: `the old key in the macOS keychain could not be deleted (${removed.message}), so the key was not replaced. Run this from a logged-in session with the login keychain unlocked`,
				};
			}
		}
		const saved = await target.save(account, encodeSecret(key), { replace: true });
		if (saved.kind !== "ok") return saved;
		// A file left behind loses to the keychain at every start, so failing to delete it is harmless.
		if (target === stores.keychain) await stores.file.remove(account);
		return { kind: "ok" };
	};
}

export type OpenAuthResult =
	| { kind: "ok"; auth: AuthService; location: string; warnings: string[] }
	| { kind: "error"; message: string };

/**
 * Delete the key of `mode` from both stores, and the paired-device list of each key found: only
 * the current mode's key may exist, so a start in the other mode cannot bring old pairings back
 * by a later start in this one. A store that cannot answer holds nothing this can see; a key
 * that is there and cannot be deleted is an error, so the start never goes on with it on disk.
 */
async function discardKeyOf(
	mode: AuthMode,
	serverId: string,
	stores: KeyStores,
	pairedDevices: PairedDeviceStore,
): Promise<{ kind: "ok" } | { kind: "error"; message: string }> {
	const account = accountOf(mode, serverId);
	for (const store of [stores.keychain, stores.file]) {
		const loaded = await store.load(account);
		if (loaded.kind !== "ok") continue;
		const removed = await store.remove(account);
		if (removed.kind !== "ok") {
			return {
				kind: "error",
				message: `the signing key of auth mode ${mode} in ${store.location} could not be deleted (${removed.message}), so the server did not start: its old pairings would work again after a later start in that mode`,
			};
		}
		const decoded = decodeSecret(loaded.secret);
		if (decoded.kind === "ok") {
			try {
				pairedDevices.remove(decoded.key.kid);
			} catch (error) {
				return {
					kind: "error",
					message: `could not delete the paired devices of auth mode ${mode}: ${error instanceof Error ? error.message : String(error)}`,
				};
			}
		}
	}
	return { kind: "ok" };
}

/**
 * Open auth mode `mode` for server `serverId`: delete the other mode's key and its paired
 * devices, pick the store, load or create the key, and load that key's paired-device list.
 * Called by `startServer` under the server lock. Each mode has its own key, under its own
 * keychain account and key file, and only the current mode's key is kept.
 */
export async function openAuth(options: {
	mode: AuthMode;
	serverId: string;
	platform: NodeJS.Platform;
	env: NodeJS.ProcessEnv;
	/** The stores of each mode: its own key file. */
	stores: (mode: AuthMode) => KeyStores;
	pairedDevices: PairedDeviceStore;
	/** The SHA-256 of the CLI credential this start wrote (`secrets.ts`). */
	cliCredentialHash?: string;
	/** Hears the service's log lines (refused pairings). */
	log?: (line: string) => void;
}): Promise<OpenAuthResult> {
	const forced = forcedStore(options.env);
	if (forced.kind !== "ok") return forced;
	const other = AUTH_MODES.find((candidate) => candidate !== options.mode);
	if (other !== undefined) {
		const discarded = await discardKeyOf(
			other,
			options.serverId,
			options.stores(other),
			options.pairedDevices,
		);
		if (discarded.kind !== "ok") return discarded;
	}
	const stores = options.stores(options.mode);
	const account = accountOf(options.mode, options.serverId);
	const picked =
		forced.forced === undefined
			? await pickAutomatic(stores, account, options.platform)
			: await pickForced(stores[forced.forced], account);
	if (picked.kind !== "ok") return picked;
	try {
		const auth = new AuthService({
			mode: options.mode,
			log: options.log,
			key: picked.key,
			pairedDevices: options.pairedDevices,
			persistKey: keyPersister(stores, account, forced.forced, options.platform),
			cliCredentialHash: options.cliCredentialHash,
		});
		return { kind: "ok", auth, location: picked.location, warnings: picked.warnings };
	} catch (error) {
		return {
			kind: "error",
			message: `could not load the paired devices: ${error instanceof Error ? error.message : String(error)}`,
		};
	}
}

/**
 * `mdxserve devices rotate-key` with no server running: no running mode to choose, so the key
 * that exists (only the last mode's is kept) gets a new one, in the store the rule picks, the
 * old one deleted from both, and the paired-device list of the old key deleted. With no key,
 * nothing is done. A leftover pair of keys from before only one was kept is rotated too.
 */
export async function rotateOffline(options: {
	serverId: string;
	platform: NodeJS.Platform;
	env: NodeJS.ProcessEnv;
	/** The stores of each mode: its own key file. */
	stores: (mode: AuthMode) => KeyStores;
	pairedDevices: PairedDeviceStore;
}): Promise<
	{ kind: "ok"; rotated: { mode: AuthMode; keyId: string }[] } | { kind: "error"; message: string }
> {
	const forced = forcedStore(options.env);
	if (forced.kind !== "ok") return forced;
	const rotated: { mode: AuthMode; keyId: string }[] = [];
	for (const mode of AUTH_MODES) {
		const stores = options.stores(mode);
		const account = accountOf(mode, options.serverId);
		const oldKeyIds: string[] = [];
		for (const [name, store] of [
			["keychain", stores.keychain],
			["file", stores.file],
		] as const) {
			if (forced.forced !== undefined && forced.forced !== name) continue;
			const loaded = await loadFrom(store, account);
			if (loaded.kind === "ok") oldKeyIds.push(loaded.key.kid);
		}
		if (oldKeyIds.length === 0) continue;
		const key = generateSigningKey();
		const persisted = await keyPersister(stores, account, forced.forced, options.platform)(key);
		if (persisted.kind !== "ok") return { kind: "error", message: persisted.message };
		for (const oldKeyId of oldKeyIds) options.pairedDevices.remove(oldKeyId);
		rotated.push({ mode, keyId: key.kid });
	}
	return { kind: "ok", rotated };
}
