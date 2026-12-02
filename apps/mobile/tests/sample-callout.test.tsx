import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, fireEvent, renderRouter, screen, waitFor, within } from "expo-router/testing-library";
import { Uniwind } from "uniwind";
import { SAMPLE_ORIGIN, SAMPLE_SERVER_ID } from "../src/sample-server/identity";
import { SERVERS_KEY, type SavedServer } from "../src/servers/store";
import { APP_ROUTES } from "./app-routes";
import { loadCompiledStylesheet, resolveTheme, unusable } from "./stylesheet/analyze.js";
import { classesInAppSource } from "./stylesheet/source-classes.js";

jest.mock("expo-constants", () => ({
	__esModule: true,
	default: { expoConfig: jest.requireActual<{ default: unknown }>("../app.config").default },
}));

const sheet = loadCompiledStylesheet();

const SAMPLE: SavedServer = {
	id: SAMPLE_SERVER_ID,
	name: "Sample server",
	version: "0.6.0",
	permissions: "restricted",
	treeSchemaVersion: 1,
	auth: "none",
	addedAt: "2026-11-29T17:02:11.000Z",
	addresses: [{ url: SAMPLE_ORIGIN, source: "sample" }],
};

const STUDIO: SavedServer = {
	id: "5b0c7a4e-2f1d-4c8b-9a3e-6d2f1b0c7a4e",
	name: "Studio",
	version: "0.7.0",
	permissions: "full",
	treeSchemaVersion: 1,
	addedAt: "2026-11-27T12:00:00.000Z",
	addresses: [{ url: "https://studio.tail1.ts.net", source: "manual" }],
};

const NOTE = /^This is the sample server\. To read your own documents,/;

function library() {
	return within(screen.getByTestId("library-content"));
}

beforeEach(async () => {
	await AsyncStorage.clear();
});

afterEach(async () => {
	await act(() => Uniwind.setTheme("light"));
});

describe("the sample server's classes", () => {
	it.each(["light", "dark"])(
		"are all in the compiled stylesheet with usable values (%s)",
		(theme) => {
			const { classes } = resolveTheme(sheet, theme);
			const names = [
				...classesInAppSource("src/sample-server/SampleRow.tsx"),
				...classesInAppSource("src/library/FirstOpen.tsx"),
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

describe.each(["light", "dark"] as const)("finding the sample server (%s)", (theme) => {
	beforeEach(async () => {
		await act(() => Uniwind.setTheme(theme));
	});

	it("says so on the first screen, under Add another way (U2)", async () => {
		await renderRouter(APP_ROUTES);
		const home = within(await screen.findByTestId("first-open"));
		expect(home.getByText(/^Don't have a server yet\?/)).toBeOnTheScreen();
		const link = home.getByRole("link", { name: "Try the sample server" });
		expect(link.props.accessibilityHint).toBe(
			"Opens Add a server, where you can add the sample server",
		);
	});

	it("reaches the sample's folders in three taps, and back on the home (U1)", async () => {
		await renderRouter(APP_ROUTES);
		// 1. The home line.
		await fireEvent.press(await screen.findByRole("link", { name: "Try the sample server" }));
		expect(screen).toHavePathname("/add");
		expect(await screen.findByText("No server yet?")).toBeOnTheScreen();
		// 2. Add on the sample's row: back to the home, which now lists its folders.
		await fireEvent.press(screen.getByLabelText("Add Sample server"));
		await waitFor(() => expect(screen).toHavePathname("/"));
		// 3. Its folder.
		await fireEvent.press(await library().findByLabelText("Examples on Sample server"));
		expect(screen).toHavePathname(`/s/${SAMPLE_SERVER_ID}/browse/sample/Examples`);
		expect(await screen.findByLabelText("Document Start here")).toBeOnTheScreen();
	});
});

describe.each(["light", "dark"] as const)("the Library with the sample server (%s)", (theme) => {
	beforeEach(async () => {
		await act(() => Uniwind.setTheme(theme));
	});

	it("names the sample on its folder row, and offers a way to add a real server (U5, C2)", async () => {
		await AsyncStorage.setItem(SERVERS_KEY, JSON.stringify({ servers: [SAMPLE] }));
		await renderRouter(APP_ROUTES);
		const row = await library().findByLabelText("Examples on Sample server");
		expect(within(row).getByText("Sample server")).toBeOnTheScreen();
		expect(library().getByText(NOTE)).toBeOnTheScreen();
		await fireEvent.press(
			library().getByRole("link", {
				name: "This is the sample server. To read your own documents, add your server.",
			}),
		);
		expect(screen).toHavePathname("/add");
		expect(await screen.findByText("Added")).toBeOnTheScreen();
	});

	it("drops the note once another server is in the list", async () => {
		await AsyncStorage.setItem(SERVERS_KEY, JSON.stringify({ servers: [SAMPLE, STUDIO] }));
		await renderRouter(APP_ROUTES);
		expect(await library().findByLabelText("Examples on Sample server")).toBeOnTheScreen();
		expect(library().queryByText(NOTE)).toBeNull();
	});
});
