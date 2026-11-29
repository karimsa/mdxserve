import { useContext, useMemo, useRef, useState } from "react";
import { View } from "react-native";
import type { AnchorFields } from "@mdxserve/client/comments/anchor";
import { collectTreeBlocks } from "@mdxserve/client/comments/tree-blocks";
import type {
	BlockNode,
	DocumentTree,
	InlineNode,
	TreeNode,
} from "@mdxserve/client/document/tree-types";
import { cellMenuItems, CellMenuContext } from "@mdxserve/ui/data-table/cell-menu";
import type { Column, Row } from "@mdxserve/ui/data-table/model";
import { TableNumbersContext, type TableNumbers } from "@mdxserve/ui/data-table/number-display";
import { CommentMarksContext, type CommentMarks } from "@mdxserve/ui/document/comment-marks";
import { NodeList } from "@mdxserve/ui/document/nodes";
import { Text } from "@mdxserve/ui/primitives/Text";
import { contextMenuFormat, ContextMenuView } from "../../modules/context-menu";
import { DocumentSelectionContext, type DocumentSelection } from "../selection/SelectableBlock";
import { CellMenu } from "./CellMenu";

const text = (value: string): InlineNode => ({ type: "text", value });

/**
 * A Markdown table of every kind of column the app infers, with bold, a link, code, a line break
 * and a key cap in cells. A duration or size cell offers Copy text and then every unit.
 */
const MARKDOWN: DocumentTree = {
	schemaVersion: 1,
	metadata: { openGraph: [] },
	toc: [],
	children: [
		{
			type: "section",
			id: "table-menu-check",
			level: 3,
			heading: [text("Table menu check")],
			children: [
				{
					type: "table",
					id: "table-menu-markdown",
					persist: false,
					align: [null, null, null, null, null],
					head: [[text("Name")], [text("Count")], [text("Share")], [text("Time")], [text("Size")]],
					rows: [
						[
							[
								{ type: "strong", children: [text("Alpha")] },
								text(" on "),
								{
									type: "link",
									href: "https://example.com/",
									title: null,
									children: [text("the site")],
								},
							],
							[text("1234.5")],
							[text("12.5%")],
							[text("1500ms")],
							[text("2 KB")],
						],
						[
							[{ type: "inlineCode", value: "beta()" }],
							[text("42")],
							[text("-15%")],
							[text("250ms")],
							[text("512 B")],
						],
						[
							// A line break copies as a new line; a key cap as its label.
							[
								text("Alice"),
								{ type: "element", id: null, tag: "br", attrs: {}, children: [] },
								text("Bob "),
								{
									type: "component",
									id: null,
									name: "Kbd",
									props: { children: "Enter" },
									children: [],
								},
							],
							[text("7")],
							[text("0%")],
							[text("90000ms")],
							[text("1.5 MB")],
						],
					],
				},
			],
		},
	],
} as unknown as DocumentTree;

/** The builtin's columns: each type the `DataTable` builtin has, with a value whose forms differ. */
const COLUMNS: Column[] = [
	{ key: "name", label: "Name", type: "text" },
	{ key: "count", label: "Count", type: "number" },
	{ key: "price", label: "Price", type: "currency", currency: "USD" },
	{ key: "share", label: "Share", type: "percent" },
	{ key: "time", label: "Time", type: "time", unit: "ms" },
	{ key: "size", label: "Size", type: "bytes", unit: "B" },
];
const ROWS: Row[] = [
	{ name: "Gamma", count: 1234567.891, price: 1234.5, share: 0.123456, time: 1500, size: 2048 },
	{ name: "Delta", count: 7, price: -3, share: 0.123456789012345, time: 90000, size: null },
];

/** The builtin as the document tree holds it, so a Comment on it anchors on its row and column. */
const BUILTIN = {
	type: "component",
	id: "table-menu-builtin",
	name: "DataTable",
	props: { rowKey: "name", caption: "Builtin, every column type", columns: COLUMNS, data: ROWS },
	children: [],
} as unknown as BlockNode;

/**
 * What a touch and hold on each builtin column's first cell offers, as the menu lists it, with
 * the reader's Tables settings (`numbers`): the text is rounded as the cell is, and a duration or
 * size lists only the units it is something in at the chosen places.
 */
function menuSummary(numbers: TableNumbers): string {
	return COLUMNS.map((column) => {
		const items = cellMenuItems({ column, value: ROWS[0][column.key] ?? null, display: numbers });
		return `${column.label} (${column.type}): ${items.map((item) => `${item.title} “${item.subtitle ?? ""}”`).join(" · ")}`;
	}).join("\n");
}

/** The thread the check puts on a cell: the builtin's Delta price, and the Markdown Time header. */
const CHECK_THREADS = ["check-thread"];

/**
 * A comment store with one thread on two cells, which a tap on either makes active or not, so
 * both highlight colours can be seen.
 */
function useCheckMarks(): CommentMarks {
	const listeners = useRef(new Set<() => void>());
	const active = useRef<string | null>(null);
	const [store] = useState<CommentMarks>(() => ({
		subscribe(listener) {
			listeners.current.add(listener);
			return () => listeners.current.delete(listener);
		},
		marksOf: () => undefined,
		cellThreads: (table, row, column) =>
			(table === "table-menu-builtin" && row === 1 && column === 2) ||
			(table === "table-menu-markdown" && row === null && column === 3)
				? CHECK_THREADS
				: undefined,
		activeThread: () => active.current,
		pressMark() {
			active.current = active.current === null ? CHECK_THREADS[0] : null;
			for (const listener of [...listeners.current]) listener();
		},
	}));
	return store;
}

/**
 * The table half of the gallery's selection check: a Markdown table and a `DataTable` builtin
 * with every column type, each cell with its menu; what each column's menu offers, as text; a
 * thread on two cells, drawn in the highlight's colour; and the anchor the last Comment made, on
 * the cell's row and column. Choosing Comment here makes no thread.
 */
export function TableMenuCheck() {
	const [anchor, setAnchor] = useState<AnchorFields | null>(null);
	const numbers = useContext(TableNumbersContext);
	const marks = useCheckMarks();
	const selection = useMemo<DocumentSelection>(
		() => ({
			blocks: collectTreeBlocks({ ...MARKDOWN, children: [...MARKDOWN.children, BUILTIN] }),
			startThread: setAnchor,
			cellAnchors: true,
		}),
		[],
	);
	return (
		<CommentMarksContext value={marks}>
			<DocumentSelectionContext value={selection}>
				<CellMenuContext value={CellMenu}>
					<Text size="sm" tone="muted" testID="table-menu-check-kind">
						{ContextMenuView
							? `Touch and hold a cell: the system menu lifts it (this build has the ContextMenu module, menu format ${contextMenuFormat}: ${contextMenuFormat === 2 ? "a header's Change unit is a submenu" : "no submenus, so a header lists its units in the menu itself"}).`
							: "Long press a cell: its menu opens as an action sheet (this app has no ContextMenu module; the development build lifts the cell instead)."}
					</Text>
					<View>
						<NodeList nodes={MARKDOWN.children as TreeNode[]} />
					</View>
					<NodeList nodes={[BUILTIN]} />
					<Text size="sm" tone="muted" testID="table-menu-check-rounding">
						{numbers.round
							? `Settings > Tables rounds to ${numbers.places} places: the cells and Copy text are rounded, and a duration or size offers only the units it is something in at ${numbers.places} places (at 2: 1500 ms offers ms, s and m).`
							: "Settings > Tables has rounding off: every digit shows, and units are offered when they are something at 2 places."}
					</Text>
					<Text size="sm" tone="muted" testID="table-menu-check-units">
						Time and Size show in the largest unit, up to the one their biggest value is at least
						one of, in which no value reads 0 at those places: the Markdown table reads s and KB at
						2 places, and ms and KB at 0. Touch and hold the Time or Size header and choose Change
						unit to show the column in a unit of your own, or Automatic again; the choice stays on
						this device.
					</Text>
					<Text size="sm" testID="table-menu-check-items">
						{menuSummary(numbers)}
					</Text>
					<Text size="sm" tone="muted" testID="table-menu-check-thread">
						The builtin&apos;s Delta price and the Markdown Time header have a thread: both are
						drawn in the highlight&apos;s colour, and a tap on the price switches them to the active
						thread&apos;s colour and back. Their menus have Show comment.
					</Text>
					<Text size="sm" testID="table-menu-check-anchor">
						{anchor
							? `Last Comment on a cell: heading ${JSON.stringify(anchor.heading)}, quote ${JSON.stringify(anchor.quote)}, cell ${JSON.stringify(anchor.cell)}`
							: "Touch and hold any cell with a value or a header and choose Comment: the anchor it would store shows here, with its table, row and column."}
					</Text>
				</CellMenuContext>
			</DocumentSelectionContext>
		</CommentMarksContext>
	);
}
