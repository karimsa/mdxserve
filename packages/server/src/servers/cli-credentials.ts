import path from "node:path";
import { mintCliToken, type SigningKey } from "../auth/jwt.js";
import { readCliKeys } from "../auth/open.js";
import { CLI_TOKEN_SECONDS } from "../auth/policy.js";
import { keychainStore } from "../auth/adapters/keychain.js";
import { keyFileStore } from "../auth/adapters/key-file.js";
import { readServerId } from "../server-info/server-id.js";
import { mdxserveHome } from "./server-registry.js";

/** A token is signed again when it has less than this left. */
const RESIGN_BELOW_SECONDS = 10;

function systemNow(): number {
	return Math.floor(Date.now() / 1000);
}

/**
 * The CLI's proof that it runs on the server's computer as the operator: a 60 second token
 * signed with the signing key, which only the operator's user can read. Keys are read once per
 * process, the keychain's first; `token(index)` signs with the key at `index`.
 */
export class CliCredentials {
	private keys: Promise<SigningKey[]> | undefined;
	private readonly tokens = new Map<number, { token: string; exp: number }>();

	constructor(
		private readonly loadKeys: () => Promise<SigningKey[]>,
		private readonly now: () => number = systemNow,
	) {}

	/** How many keys there are to try. */
	async count(): Promise<number> {
		this.keys ??= this.loadKeys().catch(() => []);
		return (await this.keys).length;
	}

	/** A CLI token signed with key `index`, reused until it has under 10 seconds left. */
	async token(index: number): Promise<string | undefined> {
		this.keys ??= this.loadKeys().catch(() => []);
		const key = (await this.keys)[index];
		if (!key) return undefined;
		const now = this.now();
		const cached = this.tokens.get(index);
		if (cached && cached.exp - now >= RESIGN_BELOW_SECONDS) return cached.token;
		const token = await mintCliToken(key, now);
		this.tokens.set(index, { token, exp: now + CLI_TOKEN_SECONDS });
		return token;
	}
}

/** The CLI's credentials from this user's keychain and `MDXSERVE_HOME`, for the server that wrote its id there. */
export function localCliCredentials(): CliCredentials {
	return new CliCredentials(async () => {
		const home = mdxserveHome();
		const serverId = readServerId(path.join(home, "config.json"));
		if (serverId === undefined) return [];
		return readCliKeys({
			serverId,
			env: process.env,
			stores: { keychain: keychainStore(), file: keyFileStore(home, { warn: () => {} }) },
		});
	});
}
