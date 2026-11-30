import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { act, render, screen } from "@testing-library/react-native";
import type { ReactElement } from "react";
import { Dimensions, StyleSheet } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { barBackgroundLayout, WORDMARK_HEADER_ON_GLASS } from "../src/header";

// The bar's reported height as a folded Duo minimizes it: 82 points, then 24.
let mockHeaderHeight = 82;
jest.mock("expo-router/react-navigation", () => ({
	...jest.requireActual<object>("expo-router/react-navigation"),
	useHeaderHeight: () => mockHeaderHeight,
}));

const NARROW = { width: 390, height: 844, scale: 3, fontScale: 1 };
const WIDE = { width: 800, height: 900, scale: 3, fontScale: 1 };

afterEach(() => {
	Dimensions.set({ window: NARROW, screen: NARROW });
	mockHeaderHeight = 82;
});

const METRICS = {
	frame: { x: 0, y: 0, width: 800, height: 900 },
	insets: { top: 24, left: 0, right: 0, bottom: 0 },
};

/** The header's background as React Navigation draws it, under a 24 point status bar. */
function bar(): ReactElement {
	return (
		<SafeAreaProvider initialMetrics={METRICS}>
			{WORDMARK_HEADER_ON_GLASS.headerBackground() as ReactElement}
		</SafeAreaProvider>
	);
}

function background() {
	return StyleSheet.flatten(screen.getByTestId("header-background").props.style);
}

describe("the header background's layout", () => {
	it("fades with the bar in a narrow window, and stays whole and full height in a wide one", () => {
		expect(barBackgroundLayout(82, 82, 0, false)).toEqual({ opacity: 1, height: undefined });
		expect(barBackgroundLayout(24, 82, 0, false)).toEqual({ opacity: 0, height: undefined });
		expect(barBackgroundLayout(24, 82, 24, true)).toEqual({ opacity: 1, height: 82 });
	});
});

describe("the header background on a device", () => {
	it("is gone once a folded (narrow) bar minimizes, whose items have moved to the vertical bar", async () => {
		Dimensions.set({ window: NARROW, screen: NARROW });
		const view = await render(bar());
		expect(background().opacity).toBe(1);
		mockHeaderHeight = 24;
		await view.rerender(bar());
		expect(background().opacity).toBe(0);
	});

	it("stays whole and as tall as the bar was when an unfolded (wide) bar minimizes over the content", async () => {
		Dimensions.set({ window: WIDE, screen: WIDE });
		const view = await render(bar());
		expect(background()).toMatchObject({ opacity: 1, height: 82, top: 0 });
		mockHeaderHeight = 24;
		await view.rerender(bar());
		expect(background()).toMatchObject({ opacity: 1, height: 82 });
	});

	it("starts again from the bar now when the window changes width", async () => {
		Dimensions.set({ window: NARROW, screen: NARROW });
		const view = await render(bar());
		mockHeaderHeight = 60;
		await act(async () => Dimensions.set({ window: WIDE, screen: WIDE }));
		await view.rerender(bar());
		expect(background()).toMatchObject({ opacity: 1, height: 60 });
	});
});
