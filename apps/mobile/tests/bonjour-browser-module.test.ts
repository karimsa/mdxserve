import { describe, expect, it, jest } from "@jest/globals";

/** `modules/bonjour-browser` as loaded on `platform`, with `native` as its native module. */
function loadOn(platform: "ios" | "android", native: object | null) {
	let loaded: typeof import("../modules/bonjour-browser") | undefined;
	jest.isolateModules(() => {
		jest.doMock("expo", () => ({ requireOptionalNativeModule: () => native }));
		const { Platform } = require("react-native") as typeof import("react-native");
		Platform.OS = platform;
		loaded = require("../modules/bonjour-browser") as typeof import("../modules/bonjour-browser");
	});
	return loaded!.BonjourBrowser;
}

describe("the Bonjour browser module", () => {
	it.each(["ios", "android"] as const)(
		"is the native module on %s where the build has it",
		(platform) => {
			const native = { start() {}, stop() {}, addListener() {} };
			expect(loadOn(platform, native)).toBe(native);
		},
	);

	it.each(["ios", "android"] as const)("is null on %s without it (Expo Go)", (platform) => {
		expect(loadOn(platform, null)).toBeNull();
	});
});
