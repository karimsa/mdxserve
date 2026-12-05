import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { Uniwind } from "uniwind";
import * as SplashScreen from "expo-splash-screen";
import { ServersProvider } from "../src/servers/ServersProvider";
import type { KeyValueStorage } from "../src/servers/storage";
import lockup from "../src/opening/lockup.json";
import { ANTICIPATION, openingDuration, READY_TIMEOUT, REVEAL } from "../src/opening/motion";
import { HASH_LOWER_BAR, OpeningOverlay } from "../src/opening/OpeningOverlay";

// The app's own build, which shows its own launch screen, so the cold start's opening plays.
jest.mock("expo-constants", () => ({
	__esModule: true,
	default: { executionEnvironment: "bare" },
}));
jest.mock("expo-splash-screen", () => ({
	preventAutoHideAsync: jest.fn(async () => true),
	setOptions: jest.fn(),
	hide: jest.fn(),
}));
let mockReducedMotion = false;
jest.mock("react-native-reanimated", () => ({
	__esModule: true,
	...jest.requireActual<object>("react-native-reanimated"),
	useReducedMotion: () => mockReducedMotion,
}));

// Required after the mocks, as the app would load it.
const { Opening, replayOpening } =
	jest.requireActual<typeof import("../src/opening/Opening")>("../src/opening/Opening");

const hide = SplashScreen.hide as jest.Mock;
/** The opening is hidden from VoiceOver, so queries must ask for hidden elements. */
const HIDDEN = { includeHiddenElements: true };

/** Stored servers whose read finishes when the test says so. */
function slowStorage() {
	let finish: (value: string | null) => void = () => {};
	const storage: KeyValueStorage = {
		getItem: () => new Promise((resolve) => (finish = resolve)),
		setItem: async () => {},
	};
	return { storage, finishRead: () => finish(null) };
}

async function renderOpening(storage: KeyValueStorage = slowStorage().storage) {
	return render(
		<ServersProvider storage={storage} probe={async () => ({ kind: "failed", cause: "none" })}>
			<Opening />
		</ServersProvider>,
	);
}

/** The overlay has been laid out; the frame after, it has drawn over the launch screen. */
async function drawOverlay() {
	await act(async () => {
		fireEvent(screen.getByTestId("opening", HIDDEN), "layout", {
			nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 844 } },
		});
	});
	await advance(20);
}

/** How far the arrow's layer has moved sideways, in points, at this frame. */
function arrowShift(): number {
	// Reanimated's test build keeps the animated style's current value on the element.
	const style = (
		screen.getByTestId("opening-arrow", HIDDEN).props.jestAnimatedStyle as {
			value: { transform?: { translateX?: number }[] };
		}
	).value;
	return style.transform?.find((step) => step.translateX !== undefined)?.translateX ?? 0;
}

/** The SVG paths drawn under a host element, in order. */
function paths(element: { children: unknown[] }): { props: Record<string, unknown> }[] {
	const found: { props: Record<string, unknown> }[] = [];
	const visit = (node: unknown) => {
		if (node === null || typeof node !== "object") return;
		const host = node as { type?: string; props: Record<string, unknown>; children: unknown[] };
		if (host.type === "RNSVGPath") found.push(host);
		for (const child of host.children ?? []) visit(child);
	};
	for (const child of element.children) visit(child);
	return found;
}

/** react-native-svg's processed fill (`{ type: 0, payload: 0xAARRGGBB }`) as `#rrggbb`. */
function fillColor(fill: unknown): string {
	const { payload } = fill as { payload: number };
	return `#${(payload & 0xffffff).toString(16).padStart(6, "0")}`;
}

async function advance(milliseconds: number) {
	await act(async () => {
		jest.advanceTimersByTime(milliseconds);
	});
}

beforeEach(() => {
	jest.useFakeTimers();
	hide.mockClear();
	mockReducedMotion = false;
});

afterEach(async () => {
	await act(() => Uniwind.setTheme("light"));
	jest.useRealTimers();
	jest.restoreAllMocks();
});

describe("the opening on a cold start", () => {
	// One test, in order, because the cold start's opening plays once per launch of the
	// JavaScript: the module keeps that, as the app does.
	it("holds the launch screen until drawn, waits for the app, animates away and never replays", async () => {
		expect(SplashScreen.preventAutoHideAsync).toHaveBeenCalled();
		expect(SplashScreen.setOptions).toHaveBeenCalledWith({ fade: false });
		const { storage, finishRead } = slowStorage();
		const view = await renderOpening(storage);
		expect(screen.getByTestId("opening", HIDDEN)).toBeOnTheScreen();
		// The launch screen stays until the overlay has drawn the same picture over it.
		expect(hide).not.toHaveBeenCalled();
		await drawOverlay();
		expect(hide).toHaveBeenCalledTimes(1);

		// The stored servers are not read yet: the opening holds still over the app.
		await advance(openingDuration(false) + 100);
		expect(screen.getByTestId("opening", HIDDEN)).toBeOnTheScreen();

		await act(async () => finishRead());
		await advance(40);
		expect(screen.getByTestId("opening", HIDDEN)).toBeOnTheScreen();
		await advance(openingDuration(false));
		expect(screen.queryByTestId("opening", HIDDEN)).toBeNull();

		// A resume, or the root layout mounting again, does not bring it back.
		await view.unmount();
		await renderOpening();
		await advance(READY_TIMEOUT);
		expect(screen.queryByTestId("opening", HIDDEN)).toBeNull();
	});
});

describe("replaying the opening", () => {
	it("plays at once over the app and unmounts when done", async () => {
		await renderOpening();
		expect(screen.queryByTestId("opening", HIDDEN)).toBeNull();
		await act(async () => replayOpening());
		await drawOverlay();
		// The arrow pulls back, then fires off to the right.
		const pulledBack = ANTICIPATION.duration / 2;
		await advance(pulledBack);
		expect(arrowShift()).toBeLessThan(0);
		// By the time the rest starts to fade, the arrow is well on its way off the screen.
		await advance(REVEAL.delay - pulledBack);
		expect(arrowShift()).toBeGreaterThan(lockup.box / 2);
		await advance(openingDuration(false) - REVEAL.delay - 40);
		expect(screen.getByTestId("opening", HIDDEN)).toBeOnTheScreen();
		await advance(60);
		expect(screen.queryByTestId("opening", HIDDEN)).toBeNull();
	});

	it("with Reduce Motion, only cross-fades, so it is gone sooner", async () => {
		mockReducedMotion = true;
		await renderOpening();
		await act(async () => replayOpening());
		await drawOverlay();
		await advance(100);
		expect(arrowShift()).toBe(0);
		await advance(openingDuration(true) - 100);
		expect(screen.queryByTestId("opening", HIDDEN)).toBeNull();
		expect(openingDuration(true)).toBeLessThan(openingDuration(false));
	});

	it("goes anyway, and takes the launch screen with it, if it never draws", async () => {
		await renderOpening();
		await act(async () => replayOpening());
		await advance(READY_TIMEOUT - 10);
		expect(screen.getByTestId("opening", HIDDEN)).toBeOnTheScreen();
		await advance(20);
		expect(screen.queryByTestId("opening", HIDDEN)).toBeNull();
		expect(hide).toHaveBeenCalled();
	});
});

describe("the opening's lockup", () => {
	it.each(["light", "dark"] as const)(
		"is drawn on the %s page colour, centred in the window, out of reach of touch and VoiceOver",
		async (theme) => {
			await act(() => Uniwind.setTheme(theme));
			await render(<OpeningOverlay playing={false} reducedMotion={false} onDrawn={() => {}} />);
			const overlay = screen.getByTestId("opening", HIDDEN);
			expect(StyleSheet.flatten(overlay.props.style)).toMatchObject({
				position: "absolute",
				top: 0,
				right: 0,
				bottom: 0,
				left: 0,
				alignItems: "center",
				justifyContent: "center",
				backgroundColor: lockup.themes[theme].page,
			});
			expect(overlay.props.pointerEvents).toBe("none");
			expect(overlay.props.accessibilityElementsHidden).toBe(true);
			expect(overlay.props.importantForAccessibility).toBe("no-hide-descendants");
			expect(
				StyleSheet.flatten(screen.getByTestId("opening-lockup", HIDDEN).props.style),
			).toMatchObject({
				width: lockup.box,
				height: lockup.box,
			});
			const fills = paths(screen.getByTestId("opening-wordmark", HIDDEN)).map((path) =>
				fillColor(path.props.fill),
			);
			expect(fills).toEqual([lockup.themes[theme].mdx, lockup.themes[theme].serve]);
		},
	);

	it("draws the arrow as its own layer, the only one that moves", async () => {
		await render(<OpeningOverlay playing={false} reducedMotion={false} onDrawn={() => {}} />);
		const layer = (testID: string) =>
			paths(screen.getByTestId(testID, HIDDEN)).map((path) => path.props.d);
		expect(layer("opening-arrow")).toEqual([lockup.mark.arrow.d]);
		expect(layer("opening-wordmark")).toEqual([lockup.wordmark.mdx, lockup.wordmark.serve]);
	});

	it("starts without the wordmark where the launch screen showed the tile alone (Android)", async () => {
		const opacity = () =>
			StyleSheet.flatten(screen.getByTestId("opening-wordmark", HIDDEN).props.style).opacity;
		await render(<OpeningOverlay playing={false} reducedMotion={false} onDrawn={() => {}} />);
		expect(opacity()).toBe(1);
		await render(
			<OpeningOverlay
				playing={false}
				reducedMotion={false}
				onDrawn={() => {}}
				withWordmark={false}
			/>,
		);
		expect(opacity()).toBe(0);
	});

	it("keeps a whole white hash behind the arrow, so the hash is complete once it has flown", async () => {
		await render(<OpeningOverlay playing={false} reducedMotion={false} onDrawn={() => {}} />);
		const hash = paths(screen.getByTestId("opening-hash", HIDDEN));
		expect(hash.map((path) => path.props.d)).toEqual([lockup.mark.hash.d, HASH_LOWER_BAR]);
		// The same white as the rest of the hash (react-native-svg passes it on as a colour value).
		expect(hash[1]!.props.stroke).toEqual(hash[0]!.props.stroke);
		// On the arrow's line, and inside its span: hidden under the arrow until it leaves.
		const [, arrowY] = /^M[\d.]+ ([\d.]+)h/.exec(lockup.mark.arrow.d)!;
		const [, barX, barY, barLength] = /^M([\d.]+) ([\d.]+)h([\d.]+)$/.exec(HASH_LOWER_BAR)!;
		expect(barY).toBe(arrowY);
		expect(Number(barX)).toBeGreaterThanOrEqual(12);
		expect(Number(barX) + Number(barLength)).toBeLessThanOrEqual(52);
	});
});
