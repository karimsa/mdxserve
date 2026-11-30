import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { router } from "expo-router";
import { act, renderRouter, screen } from "expo-router/testing-library";
import { DeviceEventEmitter, Keyboard } from "react-native";
import { APP_ROUTES } from "./app-routes";

jest.mock("expo-constants", () => ({
	__esModule: true,
	default: { expoConfig: jest.requireActual<{ default: unknown }>("../app.config").default },
}));

// The window of a folded iPhone Duo's outer display, where iOS puts the bars in a vertical bar.
jest.mock("react-native/Libraries/Utilities/useWindowDimensions", () => ({
	__esModule: true,
	default: () => ({ width: 393, height: 852, scale: 3, fontScale: 1 }),
}));

// expo-status-bar's native module, which sets the vertical bar for the whole app.
const mockSetVerticalBarBehavior = jest.fn<(behavior: string) => void>();
jest.mock("expo", () => ({
	...jest.requireActual<object>("expo"),
	requireOptionalNativeModule: (name: string) =>
		name === "ExpoStatusBar"
			? { setVerticalBarBehavior: (behavior: string) => mockSetVerticalBarBehavior(behavior) }
			: null,
}));

// The sheet's own module, present in a development build that has it and absent elsewhere.
let mockModulePresent = true;
jest.mock("../modules/sheet-vertical-bar", () => {
	const { createElement } = jest.requireActual<typeof import("react")>("react");
	const SheetVerticalBar = (props: object) => createElement("SheetVerticalBarView", props);
	return {
		get SheetVerticalBarView() {
			return mockModulePresent ? SheetVerticalBar : null;
		},
	};
});

const FULL = 2;
const HALF = 1;

interface Host {
	type: string;
	props: Record<string, unknown>;
	children?: unknown[] | null;
}

function hosts(tree: unknown): Host[] {
	if (!tree || typeof tree !== "object") return [];
	if (Array.isArray(tree)) return tree.flatMap(hosts);
	const host = tree as Host;
	return [host, ...hosts(host.children ?? [])];
}

/** The behaviour the comments sheet asks for, or null when it renders no marker. */
function sheetBehavior(): unknown {
	const marker = hosts(screen.toJSON()).find((host) => host.type === "SheetVerticalBarView");
	return marker === undefined ? null : marker.props.behavior;
}

/** iOS reports the open sheet's new height, as react-native-screens does. */
async function moveSheetTo(index: number): Promise<void> {
	const sheet = hosts(screen.toJSON()).find(
		(host) =>
			typeof host.props.onSheetDetentChanged === "function" &&
			(host.props.sheetAllowedDetents as unknown[] | undefined)?.length === 3,
	);
	if (sheet === undefined) throw new Error("No sheet is open");
	await act(async () =>
		(sheet.props.onSheetDetentChanged as (event: unknown) => void)({
			nativeEvent: { index, isStable: true },
		}),
	);
}

/** The keyboard's show or hide, as React Native's keyboard observer reports it. */
async function keyboard(event: "keyboardWillShow" | "keyboardWillHide"): Promise<void> {
	const height = event === "keyboardWillShow" ? 336 : 0;
	await act(async () =>
		DeviceEventEmitter.emit(event, {
			duration: 250,
			easing: "keyboard",
			endCoordinates: { screenX: 0, screenY: 852 - height, width: 393, height },
		}),
	);
}

async function openComments(): Promise<void> {
	await act(async () => router.push("/comments"));
}

describe("the comments sheet over a folded display's vertical bar", () => {
	beforeEach(() => {
		mockModulePresent = true;
		mockSetVerticalBarBehavior.mockClear();
	});

	it("leaves the vertical bar to iOS when the sheet opens", async () => {
		await renderRouter(APP_ROUTES);
		await openComments();
		expect(sheetBehavior()).toBe("automatic");
	});

	it("moves the status bar to the top only while the sheet is lifted to full height", async () => {
		await renderRouter(APP_ROUTES);
		await openComments();
		await moveSheetTo(FULL);
		expect(sheetBehavior()).toBe("disabled");
		await moveSheetTo(HALF);
		expect(sheetBehavior()).toBe("automatic");
	});

	it("starts again from the vertical bar each time the sheet opens", async () => {
		await renderRouter(APP_ROUTES);
		await openComments();
		await moveSheetTo(FULL);
		await act(async () => router.back());
		expect(sheetBehavior()).toBeNull();
		await openComments();
		expect(sheetBehavior()).toBe("automatic");
	});

	it("never changes the app's vertical bar, at any height of the sheet", async () => {
		await renderRouter(APP_ROUTES);
		await openComments();
		await moveSheetTo(FULL);
		await moveSheetTo(HALF);
		expect(mockSetVerticalBarBehavior).not.toHaveBeenCalled();
	});

	it("moves the status bar to the top while the keyboard lifts the sheet, at any height", async () => {
		await renderRouter(APP_ROUTES);
		await openComments();
		await moveSheetTo(HALF);
		// iOS lifts the sheet over the vertical bar for the keyboard and reports no new height.
		await keyboard("keyboardWillShow");
		expect(sheetBehavior()).toBe("disabled");
		await keyboard("keyboardWillHide");
		expect(sheetBehavior()).toBe("automatic");
		// Lifted to full height, it stays disabled when the keyboard goes.
		await moveSheetTo(FULL);
		await keyboard("keyboardWillShow");
		await keyboard("keyboardWillHide");
		expect(sheetBehavior()).toBe("disabled");
	});

	it("asks the keyboard whether it is up as a method of Keyboard, as Hermes needs", async () => {
		// React Native's `Keyboard.isVisible` reads `this`: called unbound it throws on the device
		// (strict mode), which the test runner's sloppy mode would hide.
		const isVisible = jest.spyOn(Keyboard, "isVisible").mockImplementation(function (
			this: unknown,
		) {
			if (this !== Keyboard) throw new TypeError("Keyboard.isVisible called without Keyboard");
			return true;
		});
		try {
			await renderRouter(APP_ROUTES);
			await openComments();
			expect(isVisible).toHaveBeenCalled();
			// Up when the sheet opens: the sheet counts as lifted at once.
			expect(sheetBehavior()).toBe("disabled");
		} finally {
			isVisible.mockRestore();
		}
	});

	it("does nothing without the module (Expo Go, an older development build)", async () => {
		mockModulePresent = false;
		await renderRouter(APP_ROUTES);
		await openComments();
		await moveSheetTo(FULL);
		expect(sheetBehavior()).toBeNull();
		expect(mockSetVerticalBarBehavior).not.toHaveBeenCalled();
	});
});
