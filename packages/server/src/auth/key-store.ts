/**
 * Where a server's signing key is kept: the macOS keychain (`adapters/keychain.ts`) or a key
 * file in `MDXSERVE_HOME` (`adapters/key-file.ts`). `account` is the server id. A secret is the
 * `v1.<kid>.<pkcs8>` string of `jwt.ts`; no result or message ever repeats it.
 */
export interface SigningKeyStore {
	/** What the banner says the key is in: `macOS keychain`, or the key file's path. */
	readonly location: string;
	load(
		account: string,
	): Promise<
		{ kind: "ok"; secret: string } | { kind: "absent" } | { kind: "unavailable"; message: string }
	>;
	/**
	 * Keep `secret` for `account`. Without `replace`, an existing secret is never overwritten: a
	 * sandbox can report a key that exists as absent (Gate K), and a first start must not
	 * replace it.
	 */
	save(
		account: string,
		secret: string,
		options?: { replace?: boolean },
	): Promise<{ kind: "ok" } | { kind: "unavailable"; message: string }>;
	/** Delete the secret; deleting one that is not there is `ok`. */
	remove(account: string): Promise<{ kind: "ok" } | { kind: "unavailable"; message: string }>;
}
