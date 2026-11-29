import { describe, expect, it, jest } from "@jest/globals";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { processColor, StyleSheet } from "react-native";
import { Uniwind } from "uniwind";
import "../src/global.css";
import {
	captureAnchor,
	mapNormalizedRange,
	resolveAnchor,
	type AnchorFields,
} from "@mdxserve/client/comments/anchor";
import { marksOf } from "@mdxserve/client/comments/marks";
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
import { CommentMarksContext, type CommentMarks } from "@mdxserve/ui/document/comment-marks";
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
	id: null,
	name: "DataTable",
	props: {
		id: "prices",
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
	await act(async () => menu.props.onAction({ nativeEvent: { id: String(index) } }));
}

function marksFor(tree: DocumentTree, quote: string) {
	const blocks = collectTreeBlocks(tree);
	const block = blocks.blocks.findIndex((candidate) => candidate.text === quote);
	const range = mapNormalizedRange(blocks.blocks[block].nodes, 0, quote.length)!;
	const anchor = captureAnchor(blocks.descriptions, { blockIndex: block, ...range })!;
	const marks = marksOf(blocks, new Map([["thread", resolveAnchor(anchor, blocks.index)]]));
	const pressMark = jest.fn();
	const store: CommentMarks = {
		subscribe: () => () => {},
		marksOf: (source) => marks.get(source),
		activeThread: () => null,
		pressMark,
	};
	return { store, pressMark };
}

async function draw(
	tree: DocumentTree,
	{
		menu = CellMenu,
		startThread = jest.fn<(anchor: AnchorFields) => void>(),
		marks = null,
	}: {
		menu?: typeof CellMenu | null;
		startThread?: ((anchor: AnchorFields) => void) | null;
		marks?: CommentMarks | null;
	} = {},
) {
	const copyText = jest.fn(async (_value: string) => {});
	const openLink = jest.fn();
	await render(
		<ClipboardContext value={copyText}>
			<BlockStateStorageContext value={createMemoryBlockStorage()}>
				<DocumentEnvironmentProvider value={{ ...appDocumentEnvironment, openLink }}>
					<CommentMarksContext value={marks}>
						<DocumentSelectionContext value={{ blocks: collectTreeBlocks(tree), startThread }}>
							<CellMenuContext value={menu}>
								<NodeList nodes={tree.children as TreeNode[]} />
							</CellMenuContext>
						</DocumentSelectionContext>
					</CommentMarksContext>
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
		// A converted duration shows text the tree has not got: Copy only, no Comment.
		expect(titles(menuOf("1.5 s"))).toEqual([
			"Copy text: 1.5 s",
			"Copy milliseconds: 1500 ms",
			"Copy seconds: 1.5 s",
			"Copy minutes: 0.025 m",
			"Copy hours: 0.000416666666667 h",
			"Copy days: 0.0000173611111111 d",
		]);
		expect(titles(menuOf("Count"))).toEqual([
			"Copy text: Count",
			"Sort ascending: ",
			"Sort descending: ",
			"Comment: ",
		]);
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

	it("comments on the whole body cell and the whole header, as the web anchors them", async () => {
		const { startThread } = await draw(documentOf(TABLE));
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

	it("offers no Comment where the reader may not write, nor on the builtin's cells", async () => {
		await draw(documentOf(TABLE, BUILTIN), { startThread: null });
		for (const menu of menus()) expect(titles(menu)).not.toContain("Comment: ");
		await draw(documentOf(BUILTIN));
		expect(titles(menuOf("$1,234.50"))).toEqual(["Copy text: $1,234.50", "Copy number: 1234.5"]);
		expect(titles(menuOf("Price"))).not.toContain("Comment: ");
	});

	it("shows a highlighted cell's thread from its menu, and a tap on the highlight still opens it", async () => {
		const tree = documentOf(TABLE);
		const { store, pressMark } = marksFor(tree, "Beta words");
		await draw(tree, { marks: store });
		expect(titles(menuOf("Beta words"))).toContain("Show comment: ");
		await choose(menuOf("Beta words"), "Show comment");
		expect(pressMark).toHaveBeenLastCalledWith(["thread"]);
		pressMark.mockClear();
		await fireEvent.press(screen.getByText("Beta words", { includeHiddenElements: true }));
		expect(pressMark).toHaveBeenCalledWith(["thread"]);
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
