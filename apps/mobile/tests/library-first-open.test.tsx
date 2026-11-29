import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, fireEvent, renderRouter, screen, within } from "expo-router/testing-library";
import { router } from "expo-router";
import { StyleSheet } from "react-native";
import { Uniwind } from "uniwind";
import { APP_ROUTES } from "./app-routes";
import { loadCompiledStylesheet, resolveTheme, unusable } from "./stylesheet/analyze.js";
import { classesInAppSource } from "./stylesheet/source-classes.js";
import type { ProbeResult } from "../src/servers/connection";
import { SERVERS_KEY, type KnownServer } from "../src/servers/store";

jest.mock("expo-constants", () => ({
	__esModule: true,
	default: { expoConfig: jest.requireActual<{ default: unknown }>("../app.config").default },
}));

jest.mock("../src/servers/probe", () => ({
	createProbe: () => async (): Promise<ProbeResult> => ({
		kind: "failed",
		cause: "could not connect",
	}),
}));

jest.mock("expo-camera", () => {
	const { createElement } = jest.requireActual<typeof import("react")>("react");
	const { View } = jest.requireActual<typeof import("react-native")>("react-native");
	return {
		useCameraPermissions: () => [
			{ granted: true, canAskAgain: true },
			async () => {},
			async () => {},
		],
		CameraView: (props: { testID?: string }) => createElement(View, { testID: props.testID }),
	};
});

const sheet = loadCompiledStylesheet();

const SERVER: KnownServer = {
	id: "5b0c7a4e-2f1d-4c8b-9a3e-6d2f1b0c7a4e",
	name: "Studio",
	version: "0.7.0",
	permissions: "full",
	treeSchemaVersion: 1,
	addedAt: "2026-11-27T12:00:00.000Z",
	addresses: [{ url: "https://studio.tail1.ts.net", source: "manual" }],
};

function firstOpen() {
	return within(screen.getByTestId("first-open"));
}

beforeEach(async () => {
	await AsyncStorage.clear();
});

afterEach(async () => {
	await act(() => Uniwind.setTheme("light"));
});

describe("the first-open home screen's classes", () => {
	it.each(["light", "dark"])(
		"are all in the compiled stylesheet with usable values (%s)",
		(theme) => {
			const { classes } = resolveTheme(sheet, theme);
			const names = [
				...classesInAppSource("src/library/FirstOpen.tsx"),
				...classesInAppSource("src/controls.tsx", ["SIZE_BOX", "TONE_BOX", "TONE_WORDS"]),
			];
			expect(names.length).toBeGreaterThan(8);
			expect(names.filter((name) => !(name in classes))).toEqual([]);
			const problems = names.flatMap((name) =>
				Object.entries(classes[name]).flatMap(([property, value]) => {
					const why = unusable(value);
					return why ? [`${name} ${property}: ${why}`] : [];
				}),
			);
			expect(problems).toEqual([]);
		},
	);
});

describe.each(["light", "dark"] as const)("the home screen with no server (%s)", (theme) => {
	beforeEach(async () => {
		await act(() => Uniwind.setTheme(theme));
	});

	it("shows the three steps, the scan button, one other way to add a server and the sample server", async () => {
		await renderRouter(APP_ROUTES);
		await screen.findByTestId("first-open");
		expect(firstOpen().getByText("Set up in three steps")).toBeOnTheScreen();
		// Each step is one item for VoiceOver, read with its place in the list.
		expect(
			firstOpen().getByLabelText(
				"Step 1 of 3, In your documents folder, start a server, npx @karimsa/mdxserve serve -w .",
			),
		).toBeOnTheScreen();
		expect(
			firstOpen().getByLabelText("Step 2 of 3, Show its pairing code, npx @karimsa/mdxserve pair"),
		).toBeOnTheScreen();
		expect(
			firstOpen().getByLabelText(
				"Step 3 of 3, Scan the code with this phone, A pairing code works once, for ten minutes.",
			),
		).toBeOnTheScreen();
		// The commands can be selected, so they can be copied.
		expect(firstOpen().getByText("npx @karimsa/mdxserve serve -w .").props.selectable).toBe(true);
		expect(firstOpen().getByText("npx @karimsa/mdxserve pair").props.selectable).toBe(true);
		expect(firstOpen().getByRole("button", { name: "Scan the pairing code" })).toBeOnTheScreen();
		const other = firstOpen().getByRole("link", { name: "Add another way" });
		// A touch target of at least 44 points.
		expect(StyleSheet.flatten(other.props.style)).toMatchObject({ minHeight: 44 });
		// And the sample server's line, with a target as tall.
		const sample = firstOpen().getByRole("link", { name: "Try the sample server" });
		expect(StyleSheet.flatten(sample.props.style)).toMatchObject({ minHeight: 44 });
		expect(firstOpen().queryAllByRole("link")).toHaveLength(2);
	});

	it("opens the scanner from Scan the pairing code, and Back returns to it", async () => {
		await renderRouter(APP_ROUTES);
		await fireEvent.press(await screen.findByRole("button", { name: "Scan the pairing code" }));
		expect(await screen.findByTestId("qr-camera")).toBeOnTheScreen();
		await act(async () => router.back());
		expect(screen).toHavePathname("/");
		expect(await screen.findByTestId("first-open")).toBeOnTheScreen();
	});

	it("opens Add a server from Add another way, and Back returns to it", async () => {
		await renderRouter(APP_ROUTES);
		await fireEvent.press(await screen.findByRole("link", { name: "Add another way" }));
		expect(await screen.findByTestId("add-server-content")).toBeOnTheScreen();
		await act(async () => router.back());
		expect(screen).toHavePathname("/");
		expect(await screen.findByTestId("first-open")).toBeOnTheScreen();
	});
});

describe("the same screens opened from the Servers tab", () => {
	it.each([
		["the scanner", "/servers/scan"],
		["Add a server", "/servers/add"],
	] as const)("go back to the Servers list from %s", async (_, route) => {
		await renderRouter(APP_ROUTES, { initialUrl: "/servers" });
		await act(async () => router.push(route));
		await act(async () => router.back());
		expect(screen).toHavePathname("/servers");
	});
});

describe("the home screen with a server", () => {
	it("lists the library instead of the steps", async () => {
		await AsyncStorage.setItem(SERVERS_KEY, JSON.stringify({ servers: [SERVER] }));
		await renderRouter(APP_ROUTES);
		const library = within(screen.getByTestId("library-content"));
		expect((await library.findAllByText("Studio", { exact: false })).length).toBeGreaterThan(0);
		expect(screen.queryByTestId("first-open")).toBeNull();
		expect(screen.queryByText("Set up in three steps")).toBeNull();
	});
});
