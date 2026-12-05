import { describe, expect, it, jest } from "@jest/globals";
import { toolbarIcon } from "../src/toolbar";

describe("a toolbar item's icon", () => {
	it("is the SF Symbol on iOS", () => {
		expect(toolbarIcon("line.3.horizontal.decrease", "list-filter")).toBe(
			"line.3.horizontal.decrease",
		);
	});

	it("is the lucide glyph's image on Android, where the toolbar takes no SF Symbol", () => {
		jest.isolateModules(() => {
			const { Platform } = require("react-native") as typeof import("react-native");
			Platform.OS = "android";
			const toolbar = require("../src/toolbar") as typeof import("../src/toolbar");
			const icon = toolbar.toolbarIcon("line.3.horizontal.decrease", "list-filter");
			expect(typeof icon).not.toBe("string");
			expect(icon).toBeTruthy();
		});
	});
});
