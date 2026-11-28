// jest-expo's stand-in for the ExpoSecureStore native module keeps nothing. This one is an
// in-memory keychain, so the app's own key store runs in tests; `globalThis.mdxserveSecureStore`
// lets a test read what was written to it.
jest.mock("expo-secure-store", () => {
	const items = new Map();
	globalThis.mdxserveSecureStore = items;
	return {
		...jest.requireActual("expo-secure-store"),
		getItemAsync: jest.fn(async (key) => items.get(key) ?? null),
		setItemAsync: jest.fn(async (key, value) => {
			items.set(key, value);
		}),
		deleteItemAsync: jest.fn(async (key) => {
			items.delete(key);
		}),
	};
});
