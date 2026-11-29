import { describe, expect, it, jest } from "@jest/globals";

// What the app finds of the native module: nothing (Expo Go, an older build) or a build's constants.
const mockNative: { module: Record<string, unknown> | null } = { module: null };
const mockRequireNativeView = jest.fn((name: string) => `native ${name}`);
jest.mock("expo", () => ({
	requireOptionalNativeModule: (name: string) =>
		name === "SheetVerticalBar" ? mockNative.module : null,
	requireNativeView: (name: string) => mockRequireNativeView(name),
}));

function loadView(): unknown {
	let view: unknown;
	jest.isolateModules(() => {
		view = jest.requireActual<{ SheetVerticalBarView: unknown }>(
			"../modules/sheet-vertical-bar",
		).SheetVerticalBarView;
	});
	return view;
}

describe("the sheet's vertical bar module", () => {
	it("is absent, without asking for its view, where the native module is missing", () => {
		mockNative.module = null;
		mockRequireNativeView.mockClear();
		expect(loadView()).toBeNull();
		expect(mockRequireNativeView).not.toHaveBeenCalled();
	});

	it("is absent where the build reads other props", () => {
		mockNative.module = { propsFormat: 2 };
		expect(loadView()).toBeNull();
		mockNative.module = {};
		expect(loadView()).toBeNull();
	});

	it("is the native view where the build reads these props", () => {
		mockNative.module = { propsFormat: 1 };
		expect(loadView()).toBe("native SheetVerticalBar");
	});
});
