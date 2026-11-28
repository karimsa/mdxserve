import { describe, expect, it, jest } from "@jest/globals";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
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
import { DocumentEnvironmentProvider } from "@mdxserve/ui/document/environment";
import { NodeList } from "@mdxserve/ui/document/nodes";
import { SelectableBlockContext } from "@mdxserve/ui/document/text-runs";
import type { NativeTextRun } from "../modules/selectable-text";
import { appDocumentEnvironment } from "../src/document-environment";
import { DocumentSelectionContext, selectableBlock } from "../src/selection/SelectableBlock";

// The development build's native view, as a host element the test reads the props of.
jest.mock("../modules/selectable-text", () => {
	const { createElement } = jest.requireActual<typeof import("react")>("react");
	return {
		SelectableTextView: (props: object) => createElement("SelectableTextView", props),
		selectableCells: true,
	};
});

const text = (value: string): InlineNode => ({ type: "text", value });

/** 4 columns: text, centred, number (right), and a time column the table shows in one unit. */
const SMALL: BlockNode = {
	type: "table",
	id: "small",
	persist: false,
	align: [null, "center", null, null],
	head: [[text("Name")], [text("State")], [text("Count")], [text("Time")]],
	rows: [
		[
			[{ type: "strong", children: [text("Alpha")] } as InlineNode],
			[
				{
					type: "link",
					href: "https://example.com/",
					title: null,
					children: [text("on")],
				} as InlineNode,
			],
			[text("1")],
			[text("250 ms")],
		],
		[[text("Beta words")], [{ type: "inlineCode", value: "off" }], [text("22")], [text("1 s")]],
		// A short row: its missing cells are padding the tree has not got.
		[[text("Gamma")]],
	],
};

/** 7 columns × 9 rows + the header: 70 cells, over EAGER_CELLS. */
const LARGE: BlockNode = {
	type: "table",
	id: "large",
	persist: false,
	align: Array.from({ length: 7 }, () => null),
	head: Array.from({ length: 7 }, (_, column) => [text(`Head ${column}`)]),
	rows: [...Array(9).keys()].map((row) =>
		[...Array(7).keys()].map((column) => [text(`Cell ${row}-${column}`)]),
	),
};

function documentOf(...tables: BlockNode[]): DocumentTree {
	return {
		schemaVersion: 1,
		metadata: { openGraph: [] },
		toc: [],
		children: [
			{ type: "section", id: "guide", level: 2, heading: [text("Guide")], children: tables },
		],
	} as unknown as DocumentTree;
}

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

function joined(view: Host): string {
	return (view.props.runs as NativeTextRun[]).map((run) => run.text).join("");
}

/** The table cells' native views (the section heading above is one too). */
function cellViews(): Host[] {
	return hosts(screen.toJSON()).filter(
		(host) => host.type === "SelectableTextView" && host.props.textAlign !== undefined,
	);
}

function viewOf(value: string): Host {
	const found = cellViews().find((view) => joined(view) === value);
	if (!found) throw new Error(`No selectable cell "${value}"`);
	return found;
}

async function draw(
	tree: DocumentTree,
	{
		selectable = selectableBlock,
		startThread = jest.fn<(anchor: AnchorFields) => void>(),
		openLink = jest.fn(),
	}: {
		selectable?: typeof selectableBlock;
		startThread?: ((anchor: AnchorFields) => void) | null;
		openLink?: (href: string) => void;
	} = {},
) {
	await render(
		<BlockStateStorageContext value={createMemoryBlockStorage()}>
			<DocumentEnvironmentProvider value={{ ...appDocumentEnvironment, openLink }}>
				<DocumentSelectionContext value={{ blocks: collectTreeBlocks(tree), startThread }}>
					<SelectableBlockContext value={selectable}>
						<NodeList nodes={tree.children as TreeNode[]} />
					</SelectableBlockContext>
				</DocumentSelectionContext>
			</DocumentEnvironmentProvider>
		</BlockStateStorageContext>,
	);
	return { startThread, openLink };
}

describe.each(["light", "dark"] as const)("selectable table cells (%s)", (theme) => {
	it("draws every head and body cell of a small table as native text, aligned as its column", async () => {
		Uniwind.setTheme(theme);
		await draw(documentOf(SMALL));
		expect(cellViews().map(joined)).toEqual([
			"Name",
			"State",
			"Count",
			"Time",
			"Alpha",
			"on",
			"1",
			"Beta words",
			"off",
			"22",
			"Gamma",
		]);
		expect(cellViews().map((view) => view.props.textAlign)).toEqual([
			"left",
			"center",
			"right",
			"right",
			"left",
			"center",
			"right",
			"left",
			"center",
			"right",
			"left",
		]);
		for (const view of cellViews()) {
			expect(view.props.tabularNumbers).toBe(true);
			expect(typeof view.props.lineHeight).toBe("number");
		}
		// The unit column's cells are DataTable's own text, and padding is no cell of the tree.
		const unitCell = hosts(
			screen.getByTestId("data-table-small-cell-0-3", { includeHiddenElements: true }),
		);
		expect(unitCell.some((host) => host.type === "Text" && host.children?.includes("0.25 s"))).toBe(
			true,
		);
		expect(cellViews().some((view) => joined(view).includes(" s"))).toBe(false);
		expect(cellViews().some((view) => joined(view).includes("ms"))).toBe(false);
	});
});

describe("selectable table cells' events", () => {
	it("starts a thread on words of a body cell and of a head cell", async () => {
		const { startThread } = await draw(documentOf(SMALL));
		await act(async () =>
			viewOf("Beta words").props.onComment({ nativeEvent: { start: 5, end: 10, text: "words" } }),
		);
		expect(startThread).toHaveBeenLastCalledWith({
			heading: "Guide",
			block: "Beta words",
			quote: "words",
		});
		await act(async () =>
			viewOf("State").props.onComment({ nativeEvent: { start: 0, end: 5, text: "State" } }),
		);
		expect(startThread).toHaveBeenLastCalledWith({
			heading: "Guide",
			block: "State",
			quote: "State",
		});
	});

	it("opens a cell's link on a tap", async () => {
		const { openLink } = await draw(documentOf(SMALL));
		await act(async () => viewOf("on").props.onPressRun({ nativeEvent: { index: 0 } }));
		expect(openLink).toHaveBeenCalledWith("https://example.com/");
	});

	it("still sorts on a header tap, and a long press on a header does not sort", async () => {
		await draw(documentOf(SMALL));
		const hidden = { includeHiddenElements: true };
		// jest fires the events, not the gesture: that a long press cancels the press is the
		// device's check (C12).
		await fireEvent(screen.getByLabelText("Count column header", hidden), "longPress");
		expect(screen.getByLabelText("Count column header", hidden)).toBeTruthy();
		await fireEvent.press(screen.getByLabelText("Count column header", hidden));
		expect(screen.getByLabelText("Count column header, sorted ascending", hidden)).toBeTruthy();
	});

	it("offers no Comment in a cell where the reader may not write", async () => {
		await draw(documentOf(SMALL), { startThread: null });
		for (const view of cellViews()) expect(view.props.commentTitle).toBeUndefined();
	});

	it("makes a large table's body cell native on its first long press, with the word there to select", async () => {
		await draw(documentOf(LARGE));
		// Header cells are native from the first draw; body cells are Text until pressed.
		expect(cellViews().map(joined)).toEqual(
			Array.from({ length: 7 }, (_, column) => `Head ${column}`),
		);
		const cell = screen.getByText("Cell 3-4", { includeHiddenElements: true });
		await fireEvent(cell, "longPress", { nativeEvent: { locationX: 12, locationY: 7 } });
		expect(viewOf("Cell 3-4").props.selectAt).toEqual({ x: 12, y: 7 });
		expect(cellViews()).toHaveLength(8);
		expect(screen.getByText("Cell 3-5", { includeHiddenElements: true }).props.onLongPress).toEqual(
			expect.any(Function),
		);
	});

	it("draws cells as Text, with no long press, where the module is absent", async () => {
		await draw(documentOf(SMALL, LARGE), { selectable: null });
		expect(cellViews()).toHaveLength(0);
		const hidden = { includeHiddenElements: true };
		expect(screen.getByText("Cell 3-4", hidden).props.onLongPress).toBeUndefined();
	});
});
