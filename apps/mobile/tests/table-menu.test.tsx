import { describe, expect, it, jest } from "@jest/globals";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { processColor, StyleSheet } from "react-native";
import { Uniwind } from "uniwind";
import "../src/global.css";
import type { AnchorFields } from "@mdxserve/client/comments/anchor";
import { collectTreeBlocks } from "@mdxserve/client/comments/tree-blocks";
import type {
	BlockNode,
	DocumentTree,
	InlineNode,
	TreeNode,
} from "@mdxserve/client/document/tree-types";
import { createMemoryBlockStorage } from "@mdxserve/ui/block-state/storage";
import { BlockStateStorageContext } from "@mdxserve/ui/block-state/useBlockState";
import { CellMenuContext } from "@mdxserve/ui/data-table/cell-menu";
import {
	CommentHighlightsContext,
	type CommentHighlights,
} from "@mdxserve/ui/document/comment-highlights";
import { DocumentEnvironmentProvider } from "@mdxserve/ui/document/environment";
import { NodeList } from "@mdxserve/ui/document/nodes";
import { ClipboardContext } from "@mdxserve/ui/primitives/clipboard";
import { appDocumentEnvironment } from "../src/document-environment";
import { DocumentSelectionContext } from "../src/selection/SelectableBlock";
import { CellMenu } from "../src/table-menu/CellMenu";
import { loadCompiledStylesheet, resolveTheme } from "./stylesheet/analyze.js";

// The development build's context menu view, as a host element the test reads the props of.
jest.mock("../modules/context-menu", () => {
	const { createElement } = jest.requireActual<typeof import("react")>("react");
	return { ContextMenuView: (props: object) => createElement("ContextMenuView", props) };
});

const sheet = loadCompiledStylesheet();
const text = (value: string): InlineNode => ({ type: "text", value });

/** Text, a number, a percent and a duration column; a link and bold in cells; a short row. */
const TABLE: BlockNode = {
	type: "table",
	id: "menu",
	persist: false,
	align: [null, null, null, null],
	head: [[text("Name")], [text("Count")], [text("Share")], [text("Time")]],
	rows: [
		[
			[
				{ type: "strong", children: [text("Alpha")] },
				text(" at "),
				{ type: "link", href: "https://example.com/", title: null, children: [text("the site")] },
			],
			[text("1234.5")],
			[text("12.5%")],
			[text("1500ms")],
		],
		[[text("Beta words")], [text("42")], [text("-15%")], [text("250ms")]],
		[[text("Gamma")]],
	],
};

const BUILTIN: BlockNode = {
	type: "component",
	id: "prices",
	name: "DataTable",
	props: {
		rowKey: "item",
		columns: [
			{ key: "item", label: "Item", type: "text" },
			{ key: "price", label: "Price", type: "currency", currency: "USD" },
		],
		data: [{ item: "Tea", price: 1234.5 }],
	},
	children: [],
} as unknown as BlockNode;

function documentOf(...nodes: BlockNode[]): DocumentTree {
	return {
		schemaVersion: 1,
		metadata: { openGraph: [] },
		toc: [],
		children: [
			{ type: "section", id: "guide", level: 2, heading: [text("Guide")], children: nodes },
		],
	} as unknown as DocumentTree;
}

interface Host {
	type: string;
	props: Record<string, any>;
	children: (Host | string)[] | null;
}

/** An item as the native view receives it. */
interface MenuItemSpec {
	id: string;
	title: string;
	subtitle?: string;
}

function hosts(tree: unknown): Host[] {
	if (!tree || typeof tree !== "object") return [];
	if (Array.isArray(tree)) return tree.flatMap(hosts);
	const host = tree as Host;
	return [host, ...hosts(host.children ?? [])];
}

function menus(): Host[] {
	return hosts(screen.toJSON()).filter((host) => host.type === "ContextMenuView");
}

/** The menu whose first item copies `shown`. */
function menuOf(shown: string): Host {
	const found = menus().find((menu) => (menu.props.items as MenuItemSpec[])[0]?.subtitle === shown);
	if (!found) throw new Error(`No menu for "${shown}"`);
	return found;
}

function titles(menu: Host): string[] {
	return (menu.props.items as MenuItemSpec[]).map(
		(item) => `${item.title}: ${item.subtitle ?? ""}`,
	);
}

async function choose(menu: Host, title: string) {
	const index = (menu.props.items as MenuItemSpec[]).findIndex((item) => item.title === title);
	expect(index).toBeGreaterThanOrEqual(0);
	const { id } = (menu.props.items as MenuItemSpec[])[index];
	await act(async () => menu.props.onAction({ nativeEvent: { id } }));
}

/** A store with thread "thread" on one cell (`row` null: its header), active or not. */
function threadOn(table: string, row: number | null, column: number, active = false) {
	const pressHighlight = jest.fn();
	const ids = ["thread"];
	const store: CommentHighlights = {
		subscribe: () => () => {},
		highlightsOf: () => undefined,
		cellThreads: (onTable, onRow, onColumn) =>
			onTable === table && onRow === row && onColumn === column ? ids : undefined,
		activeThread: () => (active ? "thread" : null),
		pressHighlight,
	};
	return { store, pressHighlight };
}

/** The flattened style of the box of the table's cell at a shown row and column. */
function boxStyle(table: string, shownRow: number, column: number) {
	return StyleSheet.flatten(
		screen.getByTestId(`data-table-${table}-cell-${shownRow}-${column}`, {
			includeHiddenElements: true,
		}).props.style,
	);
}

async function draw(
	tree: DocumentTree,
	{
		menu = CellMenu,
		startThread = jest.fn<(anchor: AnchorFields) => void>(),
		highlights = null,
		cellAnchors = true,
	}: {
		menu?: typeof CellMenu | null;
		startThread?: ((anchor: AnchorFields) => void) | null;
		highlights?: CommentHighlights | null;
		/** Whether the server stores cell anchors; false is a server from before them. */
		cellAnchors?: boolean;
	} = {},
) {
	const copyText = jest.fn(async (_value: string) => {});
	const openLink = jest.fn();
	await render(
		<ClipboardContext value={copyText}>
			<BlockStateStorageContext value={createMemoryBlockStorage()}>
				<DocumentEnvironmentProvider value={{ ...appDocumentEnvironment, openLink }}>
					<CommentHighlightsContext value={highlights}>
						<DocumentSelectionContext
							value={{ blocks: collectTreeBlocks(tree), startThread, cellAnchors }}
						>
							<CellMenuContext value={menu}>
								<NodeList nodes={tree.children as TreeNode[]} />
							</CellMenuContext>
						</DocumentSelectionContext>
					</CommentHighlightsContext>
				</DocumentEnvironmentProvider>
			</BlockStateStorageContext>
		</ClipboardContext>,
	);
	return { copyText, openLink, startThread };
}

describe.each(["light", "dark"] as const)("a table cell's menu (%s)", (theme) => {
	const { variables } = resolveTheme(sheet, theme);

	it("lifts every cell that shows something, on the card colour, with its forms and links", async () => {
		Uniwind.setTheme(theme);
		await draw(documentOf(TABLE));
		// 4 headers and 9 body cells with text; the short row's padding has no menu.
		expect(menus()).toHaveLength(4 + 9);
		for (const menu of menus()) {
			expect(menu.props.previewColor).toBe(processColor(variables["--surface-card"] as string));
			expect(menu.props.cornerRadius).toBe(8);
		}
		expect(titles(menuOf("Alpha at the site"))).toEqual([
			"Copy text: Alpha at the site",
			"Open link: the site",
			"Copy link: https://example.com/",
			"Comment: ",
		]);
		expect(titles(menuOf("12.5%"))).toEqual([
			"Copy text: 12.5%",
			"Copy percentage: 12.5",
			"Copy fraction: 0.125",
			"Comment: ",
		]);
		// A converted duration shows text the tree has not got; its comment is on the cell.
		expect(titles(menuOf("1.5 s"))).toEqual([
			"Copy text: 1.5 s",
			"Copy milliseconds: 1500 ms",
			"Copy seconds: 1.5 s",
			"Copy minutes: 0.025 m",
			"Comment: ",
		]);
		expect(titles(menuOf("Count"))).toEqual([
			"Copy text: Count",
			"Sort ascending: ",
			"Sort descending: ",
			"Comment: ",
		]);
	});

	it("draws a cell with a thread in the highlight's colour, the active one's in its own", async () => {
		Uniwind.setTheme(theme);
		await draw(documentOf(TABLE), { highlights: threadOn("menu", 1, 0).store });
		expect(boxStyle("menu", 1, 0).backgroundColor).toBe(variables["--comment-highlight"]);
		expect(boxStyle("menu", 0, 0).backgroundColor).toBeUndefined();
		await draw(documentOf(TABLE, BUILTIN), { highlights: threadOn("prices", 0, 1, true).store });
		expect(boxStyle("prices", 0, 1).backgroundColor).toBe(variables["--comment-highlight-active"]);
		const header = screen.getByTestId("data-table-menu-header-2", { includeHiddenElements: true });
		expect(StyleSheet.flatten(header.props.style).backgroundColor).toBeUndefined();
		await draw(documentOf(TABLE), { highlights: threadOn("menu", null, 2).store });
		const tinted = screen.getByTestId("data-table-menu-header-2", { includeHiddenElements: true });
		expect(StyleSheet.flatten(tinted.props.style).backgroundColor).toBe(
			variables["--comment-highlight"],
		);
	});
});

describe("what a cell's Copy puts on the pasteboard", () => {
	it("is the header's and the cell's drawn text: a builtin's label, a line break as a new line", async () => {
		const kbd = {
			type: "component",
			id: null,
			name: "Kbd",
			props: { children: "Enter" },
			children: [],
		};
		const br = { type: "element", id: null, tag: "br", attrs: {}, children: [] };
		const table = {
			type: "table",
			id: "drawn",
			persist: false,
			align: [null],
			head: [[kbd]],
			rows: [[[text("Alice"), br, text("Bob")]]],
		} as unknown as BlockNode;
		const { copyText } = await draw(documentOf(table));
		const header = menuOf("Enter");
		expect(titles(header).slice(0, 3)).toEqual([
			"Copy text: Enter",
			"Sort ascending: ",
			"Sort descending: ",
		]);
		expect(header.props.accessibilityLabel).toBe("Enter column header");
		await choose(header, "Copy text");
		expect(copyText).toHaveBeenLastCalledWith("Enter");
		await choose(menuOf("Alice\nBob"), "Copy text");
		expect(copyText).toHaveBeenLastCalledWith("Alice\nBob");
	});
});

describe("a table cell menu's actions", () => {
	it("copies the chosen form, and opens a link through the document's handler", async () => {
		const { copyText, openLink } = await draw(documentOf(TABLE));
		await choose(menuOf("12.5%"), "Copy fraction");
		expect(copyText).toHaveBeenLastCalledWith("0.125");
		await choose(menuOf("Alpha at the site"), "Copy text");
		expect(copyText).toHaveBeenLastCalledWith("Alpha at the site");
		await choose(menuOf("Alpha at the site"), "Open link");
		expect(openLink).toHaveBeenCalledWith("https://example.com/");
	});

	it("comments on a cell by its row and column, with its value as written", async () => {
		const { startThread } = await draw(documentOf(TABLE, BUILTIN));
		await choose(menuOf("Beta words"), "Comment");
		expect(startThread).toHaveBeenLastCalledWith({
			heading: "Guide",
			block: "Beta words",
			quote: "Beta words",
			cell: {
				version: 1,
				table: "menu",
				column: { label: "Name", index: 0 },
				row: { id: "Beta words", occurrence: 1, index: 1 },
				context: [
					{ column: "Count", value: "42" },
					{ column: "Share", value: "-15%" },
					{ column: "Time", value: "250ms" },
				],
			},
		});
		// A converted duration: the value the document holds, not the one shown.
		await choose(menuOf("1.5 s"), "Comment");
		expect(startThread).toHaveBeenLastCalledWith(
			expect.objectContaining({ quote: "1500ms", block: "1500ms" }),
		);
		// A builtin cell, every column type: its data's value, whatever it shows.
		await choose(menuOf("$1,234.50"), "Comment");
		expect(startThread).toHaveBeenLastCalledWith({
			heading: "Guide",
			block: "1234.5",
			quote: "1234.5",
			cell: {
				version: 1,
				table: "prices",
				column: { key: "price", label: "Price", index: 1 },
				row: { id: "Tea", occurrence: 1, index: 0 },
				context: [],
			},
		});
	});

	it("comments on a column header of either table, with no row", async () => {
		const { startThread } = await draw(documentOf(TABLE, BUILTIN));
		await choose(menuOf("Time"), "Comment");
		expect(startThread).toHaveBeenLastCalledWith({
			heading: "Guide",
			block: "Time",
			quote: "Time",
			cell: {
				version: 1,
				table: "menu",
				column: { label: "Time", index: 3 },
				context: [{ column: "Name" }, { column: "Count" }, { column: "Share" }],
			},
		});
		await choose(menuOf("Price"), "Comment");
		expect(startThread).toHaveBeenLastCalledWith(
			expect.objectContaining({
				quote: "Price",
				cell: expect.objectContaining({ column: { key: "price", label: "Price", index: 1 } }),
			}),
		);
	});

	it("comments as before on a server without cell anchors: a Markdown cell as written only", async () => {
		const { startThread } = await draw(documentOf(TABLE, BUILTIN), { cellAnchors: false });
		await choose(menuOf("Beta words"), "Comment");
		expect(startThread).toHaveBeenLastCalledWith({
			heading: "Guide",
			block: "Beta words",
			quote: "Beta words",
		});
		await choose(menuOf("Time"), "Comment");
		expect(startThread).toHaveBeenLastCalledWith({
			heading: "Guide",
			block: "Time",
			quote: "Time",
		});
		expect(titles(menuOf("1.5 s"))).not.toContain("Comment: ");
		expect(titles(menuOf("$1,234.50"))).toEqual(["Copy text: $1,234.50", "Copy number: 1234.5"]);
		expect(titles(menuOf("Price"))).not.toContain("Comment: ");
	});

	it("sorts from a header's menu", async () => {
		await draw(documentOf(TABLE));
		const hidden = { includeHiddenElements: true };
		await choose(menuOf("Count"), "Sort descending");
		expect(
			screen.getAllByLabelText("Count column header, sorted descending", hidden).length,
		).toBeGreaterThan(0);
		expect(titles(menuOf("Count"))).toContain("Clear sort: ");
		await choose(menuOf("Count"), "Clear sort");
		expect(screen.getAllByLabelText("Count column header", hidden).length).toBeGreaterThan(0);
	});

	it("offers no Comment where the reader may not write, and no menu on an empty cell", async () => {
		await draw(documentOf(TABLE, BUILTIN), { startThread: null });
		for (const menu of menus()) expect(titles(menu)).not.toContain("Comment: ");
		const empty = {
			...BUILTIN,
			props: { ...(BUILTIN as { props: object }).props, data: [{ item: "Tea", price: null }] },
		} as BlockNode;
		await draw(documentOf(empty));
		// The header and the one filled cell.
		expect(menus()).toHaveLength(3);
		expect(titles(menuOf("Tea"))).toContain("Comment: ");
	});

	it("shows a cell's thread from its menu, and a tap on the cell opens it", async () => {
		const { store, pressHighlight } = threadOn("menu", 1, 0);
		await draw(documentOf(TABLE), { highlights: store });
		expect(titles(menuOf("Beta words"))).toContain("Show comment: ");
		expect(titles(menuOf("Alpha at the site"))).not.toContain("Show comment: ");
		await choose(menuOf("Beta words"), "Show comment");
		expect(pressHighlight).toHaveBeenLastCalledWith(["thread"]);
		pressHighlight.mockClear();
		await fireEvent.press(screen.getByText("Beta words", { includeHiddenElements: true }));
		expect(pressHighlight).toHaveBeenCalledWith(["thread"]);
	});

	it("keeps Show comment and the tap on a cell whose value was cleared", async () => {
		const cleared = {
			...BUILTIN,
			props: { ...(BUILTIN as { props: object }).props, data: [{ item: "Tea", price: null }] },
		} as BlockNode;
		const { store, pressHighlight } = threadOn("prices", 0, 1);
		await draw(documentOf(cleared), { highlights: store });
		const menu = menus().find((candidate) =>
			(candidate.props.items as MenuItemSpec[]).some((item) => item.title === "Show comment"),
		);
		expect(menu && titles(menu)).toEqual(["Show comment: "]);
		await choose(menu!, "Show comment");
		expect(pressHighlight).toHaveBeenLastCalledWith(["thread"]);
		expect(boxStyle("prices", 0, 1).backgroundColor).toBeDefined();
	});

	it("keeps the highlight on the same data cell when the table is sorted", async () => {
		const { store } = threadOn("menu", 0, 0);
		await draw(documentOf(TABLE), { highlights: store });
		expect(boxStyle("menu", 0, 0).backgroundColor).toBeDefined();
		// Descending by name: Gamma, Beta words, then Alpha, the cell with the thread.
		await choose(menuOf("Name"), "Sort descending");
		expect(boxStyle("menu", 2, 0).backgroundColor).toBeDefined();
		expect(boxStyle("menu", 0, 0).backgroundColor).toBeUndefined();
		expect(boxStyle("menu", 1, 0).backgroundColor).toBeUndefined();
	});

	it("gives VoiceOver each item as an action of the cell, read as its text", async () => {
		const { copyText } = await draw(documentOf(TABLE));
		const menu = menuOf("12.5%");
		expect(menu.props.accessible).toBe(true);
		expect(menu.props.accessibilityLabel).toBe("12.5%");
		expect(
			menu.props.accessibilityActions.map((action: { label: string }) => action.label),
		).toEqual(["Copy text", "Copy percentage", "Copy fraction", "Comment"]);
		await act(async () => menu.props.onAccessibilityAction({ nativeEvent: { actionName: "1" } }));
		expect(copyText).toHaveBeenLastCalledWith("12.5");
		// A header stays a button that sorts when activated.
		const header = menuOf("Count");
		expect(header.props.accessibilityRole).toBe("button");
		await act(async () =>
			header.props.onAccessibilityAction({ nativeEvent: { actionName: "activate" } }),
		);
		expect(menuOf("Count").props.accessibilityLabel).toBe("Count column header, sorted ascending");
	});

	it("draws tables as before where there is no menu, and the cell text the same with one", async () => {
		await draw(documentOf(TABLE), { menu: null });
		expect(menus()).toHaveLength(0);
		const plain = StyleSheet.flatten(
			screen.getByText("12.5%", { includeHiddenElements: true }).props.style,
		);
		await draw(documentOf(TABLE));
		const withMenu = StyleSheet.flatten(
			screen.getByText("12.5%", { includeHiddenElements: true }).props.style,
		);
		expect(withMenu).toEqual(plain);
	});
});
