import AsyncStorage from "@react-native-async-storage/async-storage";
import type { KeyValueStorage } from "./storage";

/** The device's storage (AsyncStorage, which Expo Go ships). Nothing the app keeps in it is secret. */
export const deviceStorage: KeyValueStorage = {
	getItem: (key) => AsyncStorage.getItem(key),
	setItem: (key, value) => AsyncStorage.setItem(key, value),
};

/** Delete every key on the device that starts with `prefix`. */
export async function removeDeviceKeys(prefix: string): Promise<void> {
	const keys = await AsyncStorage.getAllKeys();
	const matching = keys.filter((key) => key.startsWith(prefix));
	if (matching.length > 0) await AsyncStorage.multiRemove(matching);
}
