import * as SecureStore from "expo-secure-store";
import type { SecretStore } from "./key-store";

/** The keychain item the key is kept under. */
const KEY_NAME = "mdxserve.tailscale-api-key";

/**
 * Only while the phone is unlocked, and only on this phone: the item is left out of backups
 * and never moves to another device.
 */
const OPTIONS: SecureStore.SecureStoreOptions = {
	keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

/** The Tailscale API key in the iOS keychain (expo-secure-store, which Expo Go ships). */
export const deviceKeyStore: SecretStore = {
	get: () => SecureStore.getItemAsync(KEY_NAME, OPTIONS),
	set: (value) => SecureStore.setItemAsync(KEY_NAME, value, OPTIONS),
	remove: () => SecureStore.deleteItemAsync(KEY_NAME, OPTIONS),
};
