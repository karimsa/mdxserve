import { describe, expect, it, jest } from "@jest/globals";

/** `modules/selectable-text` as loaded on `platform`, with `native` as its native module. */
function loadOn(platform: "ios" | "android", native: object | null) {
	let loaded: typeof import("../modules/selectable-text") | undefined;
	jest.isolateModules(() => {
		jest.doMock("expo", () => ({
			requireOptionalNativeModule: () => native,
			requireNativeView: () => () => null,
		}));
		const { Platform } = require("react-native") as typeof import("react-native");
		Platform.OS = platform;
		loaded = require("../modules/selectable-text") as typeof import("../modules/selectable-text");
	});
	if (!loaded) throw new Error("The module did not load");
	return loaded;
}

describe("the selectable text module", () => {
	it.each(["ios", "android"] as const)(
		"draws with the native view on %s when the build reads this runs format",
		(platform) => {
			const loaded = loadOn(platform, { runsFormat: 2 });
			expect(loaded.runsFormats.native).toBe(2);
			expect(loaded.SelectableTextView).not.toBeNull();
		},
	);

	it.each(["ios", "android"] as const)(
		"leaves the text to Text on %s with another format or no module (Expo Go)",
		(platform) => {
			expect(loadOn(platform, { runsFormat: 1 }).SelectableTextView).toBeNull();
			const absent = loadOn(platform, null);
			expect(absent.runsFormats.native).toBeNull();
			expect(absent.SelectableTextView).toBeNull();
		},
	);
});
