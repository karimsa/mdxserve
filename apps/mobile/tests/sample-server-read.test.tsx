import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { onlineManager } from "@tanstack/react-query";
import { Image } from "react-native";
import { fireEvent, renderRouter, screen, within } from "expo-router/testing-library";
import { SAMPLE_ORIGIN, SAMPLE_SERVER_ID } from "../src/sample-server/identity";
import { SERVERS_KEY, type SavedServer } from "../src/servers/store";
import { TREE_SCHEMA_VERSION } from "../src/servers/tree-schema";
import { assetUrlOn } from "../src/servers/transport";
import { APP_ROUTES } from "./app-routes";
import { inUnfoldedLandscape } from "./unfolded-landscape";

jest.mock("expo-constants", () => ({
	__esModule: true,
	default: { expoConfig: jest.requireActual<{ default: unknown }>("../app.config").default },
}));

// Every live update socket the app asks for (S9): the sample must ask for none.
const mockSockets: string[] = [];
jest.mock("@mdxserve/client/live-update", () => ({
	createLiveUpdates: (origin: string) => {
		mockSockets.push(origin);
		return {
			joinDocument() {},
			leaveDocument() {},
			onDocChanged: () => () => {},
			onListingChanged: () => () => {},
			onRootsChanged: () => () => {},
			onOpenRequest: () => () => {},
			reportFocus() {},
			close() {},
		};
	},
}));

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

const fetchCalls: unknown[] = [];
const realFetch = global.fetch;

beforeEach(async () => {
	mockSockets.length = 0;
	fetchCalls.length = 0;
	// The sample makes no network request (S4).
	global.fetch = ((...args: unknown[]) => {
		fetchCalls.push(args[0]);
		return Promise.reject(new Error("no network in this test"));
	}) as typeof fetch;
	await AsyncStorage.clear();
	await AsyncStorage.setItem(SERVERS_KEY, JSON.stringify({ servers: [SAMPLE] }));
	// The phone is offline: the sample's queries still run (S5, U4).
	onlineManager.setOnline(false);
});

afterEach(() => {
	onlineManager.setOnline(true);
	global.fetch = realFetch;
});

function library() {
	return within(screen.getByTestId("library-content"));
}

// The comments are a column beside the document here, as on an unfolded Duo in landscape.
inUnfoldedLandscape();

describe("reading the sample server offline", () => {
	it("lists Examples, opens a folder and a document with its image, with no network call", async () => {
		await renderRouter(APP_ROUTES);
		await fireEvent.press(await library().findByLabelText("Examples on Sample server"));
		expect(screen).toHavePathname(`/s/${SAMPLE_SERVER_ID}/browse/sample/Examples`);
		expect(await screen.findByText("notes.txt")).toBeOnTheScreen();
		await fireEvent.press(await screen.findByLabelText("Document Markdown tour"));
		expect(await screen.findByRole("heading", { name: "Markdown tour" })).toBeOnTheScreen();
		expect(fetchCalls).toEqual([]);
		expect(mockSockets).toEqual([]);
	});

	it("opens a nested folder", async () => {
		await renderRouter(APP_ROUTES, {
			initialUrl: `/s/${SAMPLE_SERVER_ID}/browse/sample/Examples/nested/deep`,
		});
		expect(await screen.findByLabelText(/^Document /)).toBeOnTheScreen();
		expect(fetchCalls).toEqual([]);
	});

	it("opens Start here, with its task list", async () => {
		await renderRouter(APP_ROUTES, {
			initialUrl: `/s/${SAMPLE_SERVER_ID}/doc/sample/Examples/00-start-here.md`,
		});
		expect(await screen.findByRole("heading", { name: "Start here" })).toBeOnTheScreen();
		expect(await screen.findByText("Tick this box")).toBeOnTheScreen();
		expect(fetchCalls).toEqual([]);
	});

	it("finds a sample document from the Search tab", async () => {
		await renderRouter(APP_ROUTES, { initialUrl: "/search" });
		await fireEvent.changeText(await screen.findByTestId("search-field"), "sparkline");
		expect(await screen.findByLabelText(/Examples\/07-charts\.mdx$/)).toBeOnTheScreen();
		expect(fetchCalls).toEqual([]);
	});

	it("says a missing sample document is not found", async () => {
		await renderRouter(APP_ROUTES, {
			initialUrl: `/s/${SAMPLE_SERVER_ID}/doc/sample/Examples/gone.md`,
		});
		expect(
			await screen.findByText(
				"This document is not on the server, or the server will not show it.",
			),
		).toBeOnTheScreen();
		expect(fetchCalls).toEqual([]);
	});
});

describe("a sample document's images", () => {
	it("load the image bundled with the app, never the sample's address (U7)", () => {
		// Under jest a required image is `{ testUri }`; on a device React Native resolves its asset
		// id to a URI the same way.
		jest.spyOn(Image, "resolveAssetSource").mockImplementation((source) => ({
			uri: `file:///bundle/${(source as unknown as { testUri: string }).testUri}`,
			width: 1,
			height: 1,
			scale: 1,
		}));
		const uri = assetUrlOn(
			SAMPLE_ORIGIN,
			"/__mdxserve/getAsset?path=%2Fsample%2FExamples%2Fassets%2Flogo.png",
		);
		expect(uri).toMatch(/logo\.png/);
		expect(uri).not.toContain("sample.mdxserve.invalid");
		expect(uri).not.toContain("getAsset");
		jest.restoreAllMocks();
	});

	it("keep a web image and an unknown path as they are", () => {
		expect(assetUrlOn(SAMPLE_ORIGIN, "https://example.com/a.png")).toBe(
			"https://example.com/a.png",
		);
		const missing = "/__mdxserve/getAsset?path=%2Fsample%2Fnone.png";
		expect(assetUrlOn(SAMPLE_ORIGIN, missing)).toBe(missing);
	});

	it("on a real server, load from its origin", () => {
		expect(assetUrlOn("https://box.ts.net", "/__mdxserve/getAsset?path=%2Fa.png")).toBe(
			"https://box.ts.net/__mdxserve/getAsset?path=%2Fa.png",
		);
	});
});

describe("the sample server's generated data", () => {
	it("has the tree schema this app renders (S17)", () => {
		const manifest = jest.requireActual<{ treeSchemaVersion: number; format: number }>(
			"../assets/generated/sample-server/manifest.json",
		);
		expect(manifest.treeSchemaVersion).toBe(TREE_SCHEMA_VERSION);
		expect(manifest.format).toBe(1);
	});
});
