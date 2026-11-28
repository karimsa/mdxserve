/**
 * Where the Tailscale API key is kept: the keychain on the device (`device-key-store.ts`),
 * memory in tests. Never AsyncStorage, which is not encrypted and is backed up.
 */
export interface SecretStore {
	get(): Promise<string | null>;
	set(value: string): Promise<void>;
	remove(): Promise<void>;
}

/**
 * A store that lives as long as the object.
 * @internal Exported for its tests.
 */
export function createMemorySecretStore(initial: string | null = null): SecretStore {
	let value = initial;
	return {
		get: async () => value,
		set: async (next) => {
			value = next;
		},
		remove: async () => {
			value = null;
		},
	};
}
