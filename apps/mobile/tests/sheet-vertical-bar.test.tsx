import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { router } from "expo-router";
import { act, renderRouter, screen } from "expo-router/testing-library";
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

/** The open sheet's native screen. */
function openSheet(): Host {
	const sheet = hosts(screen.toJSON()).find(
		(host) =>
			typeof host.props.onSheetDetentChanged === "function" &&
			(host.props.sheetAllowedDetents as unknown[] | undefined)?.length === 3,
	);
	if (sheet === undefined) throw new Error("No sheet is open");
	return sheet;
}

/** iOS reports the open sheet's new height, as react-native-screens does. */
async function moveSheetTo(index: number): Promise<void> {
	const sheet = openSheet();
	await act(async () =>
		(sheet.props.onSheetDetentChanged as (event: unknown) => void)({
			nativeEvent: { index, isStable: true },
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

	it("slides the status bar to its new place rather than fading it", async () => {
		await renderRouter(APP_ROUTES);
		await openComments();
		expect(openSheet().props.statusBarAnimation).toBe("slide");
	});

	it("never changes the app's vertical bar, at any height of the sheet", async () => {
		await renderRouter(APP_ROUTES);
		await openComments();
		await moveSheetTo(FULL);
		await moveSheetTo(HALF);
		expect(mockSetVerticalBarBehavior).not.toHaveBeenCalled();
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
