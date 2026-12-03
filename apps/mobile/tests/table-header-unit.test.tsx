import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, fireEvent, renderRouter, screen } from "expo-router/testing-library";
import { ActionSheetIOS, Platform } from "react-native";
import { Uniwind } from "uniwind";
import type { ServerInfo } from "@mdxserve/shared/server-info";
import type { ProbeResult } from "../src/servers/connection";
import { SERVERS_KEY, type SavedServer } from "../src/servers/store";
import { APP_ROUTES } from "./app-routes";

/*
 * A reader picks a duration or size column's unit from its header's menu: the column shows in it
 * at once, the choice is kept on this device for that server's document and table only, and
 * nothing is written to the document or sent to the server.
 */

jest.mock("expo-constants", () => ({
	__esModule: true,
	default: { expoConfig: jest.requireActual<{ default: unknown }>("../app.config").default },
}));

// The development build's context menu view, as a host element the test reads the props of;
// `mockNative.present` false is Expo Go (no module: the action sheet), and `format` the menu
// format the build reads (1: 617a8ba2, flat only; 2: submenus).
const mockNative: { present: boolean; format: 1 | 2 } = { present: true, format: 2 };
jest.mock("../modules/context-menu", () => {
	const { createElement } = jest.requireActual<typeof import("react")>("react");
	return {
		get ContextMenuView() {
			return mockNative.present ? (props: object) => createElement("ContextMenuView", props) : null;
		},
		get contextMenuFormat() {
			return mockNative.present ? mockNative.format : null;
		},
	};
});

const STUDIO = "5b0c7a4e-2f1d-4c8b-9a3e-6d2f1b0c7a4e";
const STUDIO_URL = "https://studio.tail1.ts.net";
const DOC = "/srv/example/runs.md";
const DOC_URL = `/s/${STUDIO}/doc/srv/example/runs.md`;

const info: ServerInfo = {
	id: STUDIO,
	name: "Studio",
	version: "0.7.0",
	permissions: "full",
	mermaidVersion: "10.9.8",
	treeSchemaVersion: 1,
	tailnetUrls: [],
};
const known: SavedServer = {
	id: STUDIO,
	name: "Studio",
	version: "0.7.0",
	permissions: "full",
	treeSchemaVersion: 1,
	addedAt: "2026-11-27T12:00:00.000Z",
	addresses: [{ url: STUDIO_URL, source: "manual" }],
};

const text = (value: string) => ({ type: "text", value });
/** A Markdown table with a duration and a size column, as the server sends it. */
const DOCUMENT = {
	schemaVersion: 1,
	metadata: { openGraph: [] },
	toc: [],
	children: [
		{
			type: "section",
			id: "runs",
			level: 1,
			heading: [text("Runs")],
			children: [
				{
					type: "table",
					id: "runs-table",
					persist: true,
					align: [null, null, null],
					head: [[text("Run")], [text("Time")], [text("Size")]],
					rows: [
						[[text("a")], [text("1500ms")], [text("2 KB")]],
						[[text("b")], [text("250ms")], [text("512 B")]],
						[[text("c")], [text("90000ms")], [text("1.5 MB")]],
					],
				},
			],
		},
	],
};

const mockGetDocument = jest.fn(async (_: { path: string }) => ({
	document: DOCUMENT,
	version: "v1",
}));
const mockGetNodeSource = jest.fn(async () => ({ markdown: "", version: "v1" }));
const mockSaveDocNode = jest.fn(async () => ({ version: "v2" }));
const mockProbe = jest.fn(async (origin: string): Promise<ProbeResult> =>
	origin === STUDIO_URL ? { kind: "ok", info } : { kind: "failed", cause: "could not connect" },
);
jest.mock("../src/servers/probe", () => ({ createProbe: () => mockProbe }));
jest.mock("@mdxserve/client/api", () => ({
	createApiClient: () => ({
		getDocument: { query: mockGetDocument },
		getNodeSource: { query: mockGetNodeSource },
		saveDocNode: { mutate: mockSaveDocNode },
	}),
}));
jest.mock("@mdxserve/client/live-update", () => ({
	createLiveUpdates: () => ({
		joinDocument() {},
		leaveDocument() {},
		onDocChanged: () => () => {},
		onListingChanged: () => () => {},
		onRootsChanged: () => () => {},
		onOpenRequest: () => () => {},
		reportFocus() {},
		close() {},
	}),
}));

interface Host {
	type: string;
	props: Record<string, any>;
	children: (Host | string)[] | null;
}
function hosts(tree: unknown): Host[] {
	if (!tree || typeof tree !== "object") return [];
	if (Array.isArray(tree)) return tree.flatMap(hosts);
	const host = tree as Host;
	return [host, ...hosts(host.children ?? [])];
}

/** The header menu of the column whose header reads `label`. */
function headerMenu(label: string): Host {
	const menu = hosts(screen.toJSON()).find(
		(host) =>
			host.type === "ContextMenuView" &&
			typeof host.props.accessibilityLabel === "string" &&
			host.props.accessibilityLabel.startsWith(`${label} column header`),
	);
	if (!menu) throw new Error(`No header menu for ${label}`);
	return menu;
}
interface Spec {
	id: string;
	title: string;
	subtitle?: string;
	checked?: boolean;
	children?: Spec[];
}
/** The items the native view gets, a submenu's indented under it with "> ". */
const listed = (menu: Host) => {
	const lines = (items: Spec[], indent: string): string[] =>
		items.flatMap((item) => [
			`${indent}${item.checked ? "✓ " : ""}${item.title}${item.subtitle ? `: ${item.subtitle}` : ""}`,
			...lines(item.children ?? [], `${indent}> `),
		]);
	return lines(menu.props.items as Spec[], "");
};
/** Chooses the item titled `title`, in a submenu or not, as the native view reports it. */
async function choose(menu: Host, title: string) {
	const find = (items: Spec[]): Spec | undefined =>
		items.find((item) => item.title === title) ??
		items.map((item) => find(item.children ?? [])).find(Boolean);
	const item = find(menu.props.items as Spec[]);
	expect(item).toBeDefined();
	await act(async () => menu.props.onAction({ nativeEvent: { id: item!.id } }));
}
/** The text of each body cell of the column at `index`. */
const column = (index: number) =>
	screen.getAllByTestId(new RegExp(`^data-table-runs-table-cell-\\d+-${index}$`)).map((cell) =>
		hosts(cell)
			.filter((host) => host.type === "Text")
			.flatMap((host) => (host.children ?? []).filter((child) => typeof child === "string"))
			.join(""),
	);

/** Every key the app keeps on the device that a table's state lives under. */
async function tableKeys() {
	return (await AsyncStorage.getAllKeys()).filter((key) => key.includes("mdxserve:block:"));
}

beforeEach(async () => {
	await AsyncStorage.clear();
	await AsyncStorage.setItem(SERVERS_KEY, JSON.stringify({ servers: [known] }));
	mockNative.present = true;
	mockNative.format = 2;
	mockGetDocument.mockClear();
	mockSaveDocNode.mockClear();
	mockGetNodeSource.mockClear();
});
afterEach(async () => {
	await act(() => Uniwind.setTheme("light"));
});

describe.each(["light", "dark"] as const)("a duration or size header's unit (%s)", (theme) => {
	beforeEach(async () => {
		await act(() => Uniwind.setTheme(theme));
	});

	it("offers Change unit, a submenu of Automatic and every unit, on a build that nests menus", async () => {
		await renderRouter(APP_ROUTES, { initialUrl: DOC_URL });
		await screen.findByTestId("data-table-runs-table");
		expect(listed(headerMenu("Time"))).toEqual([
			"Copy text: Time",
			"Sort ascending",
			"Sort descending",
			"Change unit: Automatic: seconds",
			"> ✓ Automatic: Now seconds",
			"> Show in milliseconds",
			"> Show in seconds",
			"> Show in minutes",
			"> Show in hours",
			"> Show in days",
			"Comment",
		]);
		expect(listed(headerMenu("Size"))).toEqual([
			"Copy text: Size",
			"Sort ascending",
			"Sort descending",
			"Change unit: Automatic: KB",
			"> ✓ Automatic: Now KB",
			"> Show in bytes",
			"> Show in KB",
			"> Show in MB",
			"> Show in GB",
			"> Show in TB",
			"> Show in PB",
			"Comment",
		]);
		// None of the unit items is at the top level.
		const top = (headerMenu("Time").props.items as Spec[]).map((item) => item.title);
		expect(top.filter((title) => title === "Automatic" || title.startsWith("Show in"))).toEqual([]);
		await choose(headerMenu("Time"), "Show in minutes");
		expect(column(1)).toEqual(["0.03 m", "0 m", "1.5 m"]);
		expect(listed(headerMenu("Time"))).toContain("Change unit: Minutes");
		expect(listed(headerMenu("Time"))).toContain("> ✓ Show in minutes");
		// VoiceOver: every unit choice is an action of its own, read well alone.
		const actions = (headerMenu("Time").props.accessibilityActions as { label?: string }[]).map(
			(action) => action.label,
		);
		expect(actions).toEqual(
			expect.arrayContaining(["Show in seconds", "Automatic unit, now seconds"]),
		);
		expect(actions).not.toContain("Change unit");
		await act(async () =>
			headerMenu("Time").props.onAccessibilityAction({
				nativeEvent: {
					actionName: (
						headerMenu("Time").props.accessibilityActions as {
							name: string;
							label?: string;
						}[]
					).find((action) => action.label === "Automatic unit, now seconds")!.name,
				},
			}),
		);
		expect(column(1)).toEqual(["1.5 s", "0.25 s", "90 s"]);
	});

	it("offers Automatic and every unit after the sort orders, flat, on a build that cannot nest", async () => {
		mockNative.format = 1;
		await renderRouter(APP_ROUTES, { initialUrl: DOC_URL });
		await screen.findByTestId("data-table-runs-table");
		expect(listed(headerMenu("Time"))).toEqual([
			"Copy text: Time",
			"Sort ascending",
			"Sort descending",
			"✓ Automatic: Now seconds",
			"Show in milliseconds",
			"Show in seconds",
			"Show in minutes",
			"Show in hours",
			"Show in days",
			"Comment",
		]);
		expect(listed(headerMenu("Size"))).toEqual([
			"Copy text: Size",
			"Sort ascending",
			"Sort descending",
			"✓ Automatic: Now KB",
			"Show in bytes",
			"Show in KB",
			"Show in MB",
			"Show in GB",
			"Show in TB",
			"Show in PB",
			"Comment",
		]);
		// No unit items on a column that is not a duration or a size.
		expect(listed(headerMenu("Run"))).not.toContain("✓ Automatic");
		expect(headerMenu("Time").props.accessibilityLabel).toBe("Time column header, in seconds");
	});

	it("shows the column in the chosen unit at once, and Automatic puts it back", async () => {
		mockNative.format = 1;
		await renderRouter(APP_ROUTES, { initialUrl: DOC_URL });
		await screen.findByTestId("data-table-runs-table");
		expect(column(1)).toEqual(["1.5 s", "0.25 s", "90 s"]);
		await choose(headerMenu("Time"), "Show in minutes");
		// A unit the reader picks wins over the automatic one, even where a value reads 0.
		expect(column(1)).toEqual(["0.03 m", "0 m", "1.5 m"]);
		expect(screen.getByText("· m")).toBeOnTheScreen();
		expect(listed(headerMenu("Time"))).toContain("✓ Show in minutes");
		expect(listed(headerMenu("Time"))).toContain("Automatic: Now seconds");
		expect(headerMenu("Time").props.accessibilityLabel).toBe("Time column header, in minutes");
		// VoiceOver reaches the same items as the header's actions.
		const actions = headerMenu("Time").props.accessibilityActions as { label?: string }[];
		expect(actions.map((action) => action.label)).toContain("Show in milliseconds");
		await choose(headerMenu("Time"), "Automatic");
		expect(column(1)).toEqual(["1.5 s", "0.25 s", "90 s"]);
		expect(listed(headerMenu("Time"))).toContain("✓ Automatic: Now seconds");
	});

	it("keeps the choice on this device for this server's table, and sends nothing to the server", async () => {
		const first = await renderRouter(APP_ROUTES, { initialUrl: DOC_URL });
		await screen.findByTestId("data-table-runs-table");
		await choose(headerMenu("Size"), "Show in bytes");
		expect(column(2)).toEqual(["2,048 B", "512 B", "1,572,864 B"]);
		await act(async () => {});
		const keys = await tableKeys();
		expect(keys).toEqual([
			`mdxserve:server:${JSON.stringify(STUDIO)}:mdxserve:block:${JSON.stringify([1, "table", DOC, "runs-table"])}`,
		]);
		expect(JSON.parse((await AsyncStorage.getItem(keys[0]))!).units).toEqual({
			"column-2": "B",
		});
		// The document is only read: no write, no source fetched for editing.
		expect(mockSaveDocNode).not.toHaveBeenCalled();
		expect(mockGetNodeSource).not.toHaveBeenCalled();
		expect(mockGetDocument.mock.calls.every(([input]) => input.path === DOC)).toBe(true);

		await act(async () => first.unmount());
		await renderRouter(APP_ROUTES, { initialUrl: DOC_URL });
		await screen.findByTestId("data-table-runs-table");
		await act(async () => {});
		expect(column(2)).toEqual(["2,048 B", "512 B", "1,572,864 B"]);
		expect(listed(headerMenu("Size"))).toContain("> ✓ Show in bytes");
	});

	it("opens the header's items in an action sheet without the native menu, and a tap still sorts", async () => {
		mockNative.present = false;
		const platform = Platform.OS;
		Platform.OS = "ios";
		// Change unit (the fourth item), then Show in milliseconds (the second of its sheet).
		const answers = [3, 1];
		const sheet = jest
			.spyOn(ActionSheetIOS, "showActionSheetWithOptions")
			.mockImplementation((_, callback) => callback(answers.shift()!));
		try {
			await renderRouter(APP_ROUTES, { initialUrl: DOC_URL });
			await screen.findByTestId("data-table-runs-table");
			const header = screen.getByTestId("data-table-runs-table-header-1");
			await act(async () => fireEvent(header, "longPress"));
			expect(sheet.mock.calls[0][0].options).toEqual([
				"Copy text: Time",
				"Sort ascending",
				"Sort descending",
				"Change unit: Automatic: seconds",
				"Comment",
				"Cancel",
			]);
			expect(sheet.mock.calls[1][0].options).toEqual([
				"Automatic: Now seconds ✓",
				"Show in milliseconds",
				"Show in seconds",
				"Show in minutes",
				"Show in hours",
				"Show in days",
				"Cancel",
			]);
			expect(column(1)).toEqual(["1,500 ms", "250 ms", "90,000 ms"]);
			await act(async () => fireEvent.press(header));
			expect(screen.getByText("↑")).toBeOnTheScreen();
		} finally {
			sheet.mockRestore();
			Platform.OS = platform;
		}
	});
});
