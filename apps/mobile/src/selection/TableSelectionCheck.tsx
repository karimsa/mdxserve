import { useCallback, useMemo, useRef, useState } from "react";
import { View } from "react-native";
import type { AnchorFields } from "@mdxserve/client/comments/anchor";
import { collectTreeBlocks } from "@mdxserve/client/comments/tree-blocks";
import type {
	BlockNode,
	DocumentTree,
	InlineNode,
	TreeNode,
} from "@mdxserve/client/document/tree-types";
import { EAGER_CELLS } from "@mdxserve/ui/data-table/cell-context";
import { NodeList } from "@mdxserve/ui/document/nodes";
import { SelectableBlockContext } from "@mdxserve/ui/document/text-runs";
import { Pressable } from "@mdxserve/ui/primitives/Pressable";
import { Text } from "@mdxserve/ui/primitives/Text";
import {
	DocumentSelectionContext,
	selectableBlock,
	type DocumentSelection,
} from "./SelectableBlock";

const text = (value: string): InlineNode => ({ type: "text", value });

/**
 * 4 columns × 8 rows (36 cells): left, centred and right columns, a numeric one, bold, a link,
 * a chip and a cell of three lines.
 */
const SMALL: BlockNode = {
	type: "table",
	id: "selection-check-small",
	persist: false,
	align: [null, "center", "right", null],
	head: [[text("Name")], [text("Status")], [text("Note")], [text("Count")]],
	rows: Array.from({ length: 8 }, (_, row) => [
		row === 0
			? [{ type: "strong", children: [text("Bold name")] } as InlineNode]
			: [text(`Row ${row + 1}`)],
		row === 1
			? [
					{
						type: "link",
						href: "https://example.com/",
						title: null,
						children: [text("a link")],
					} as InlineNode,
				]
			: [text(row % 2 === 0 ? "on" : "off")],
		row === 2
			? [
					text("A note long enough to wrap over three lines in this narrow column, with "),
					{ type: "inlineCode", value: "code" } as InlineNode,
					text(" in it."),
				]
			: row === 3
				? [{ type: "inlineCode", value: "npm" } as InlineNode]
				: [text(`Note ${row + 1}`)],
		[text(String((row + 1) * 1111))],
	]),
};

/** 6 columns × 40 rows (246 cells with the header): body cells arm on a long press. */
const LARGE: BlockNode = {
	type: "table",
	id: "selection-check-large",
	persist: false,
	align: Array.from({ length: 6 }, () => null),
	head: Array.from({ length: 6 }, (_, column) => [text(`Column ${column + 1}`)]),
	rows: [...Array(40).keys()].map((row) =>
		[...Array(6).keys()].map((column) => [
			text(column === 5 ? String(row * 37) : `Cell ${row + 1}.${column + 1} words`),
		]),
	),
};

function documentOf(table: BlockNode): DocumentTree {
	return {
		schemaVersion: 1,
		metadata: { openGraph: [] },
		toc: [],
		children: [
			{
				type: "section",
				id: "table-check",
				level: 3,
				heading: [text("Table check")],
				children: [table],
			},
		],
	} as unknown as DocumentTree;
}

function round(value: number): string {
	return value.toFixed(1);
}

interface Timing {
	/** When the selectable table was first drawn. */
	start: number;
	/** The last native size report from one of its cells. */
	last: number;
	reports: number;
}

/** One table drawn selectable and with `Text`, its two heights and how long its cells took. */
function TableSample({
	table,
	onAnchor,
}: {
	table: BlockNode;
	onAnchor: (anchor: AnchorFields) => void;
}) {
	const tree = useMemo(() => documentOf(table), [table]);
	const nodes = tree.children as TreeNode[];
	const [heights, setHeights] = useState({ selectable: 0, text: 0 });
	const [timing, setTiming] = useState<Timing | null>(null);
	const start = useRef(performance.now());
	const onHeights = useCallback((_: object, measured: { layout: number; native: number }) => {
		if (measured.native <= 0) return;
		const now = performance.now();
		setTiming((previous) => ({
			start: start.current,
			last: now,
			reports: (previous?.reports ?? 0) + 1,
		}));
	}, []);
	const selection = useMemo<DocumentSelection>(
		() => ({ blocks: collectTreeBlocks(tree), startThread: onAnchor, onHeights }),
		[tree, onAnchor, onHeights],
	);
	const cells = table.type === "table" ? (table.rows.length + 1) * table.head.length : 0;

	return (
		<View>
			<DocumentSelectionContext value={selection}>
				<View
					onLayout={(event) => {
						const height = event.nativeEvent.layout.height;
						setHeights((previous) => ({ ...previous, selectable: height }));
					}}
				>
					<SelectableBlockContext value={selectableBlock}>
						<NodeList nodes={nodes} />
					</SelectableBlockContext>
				</View>
			</DocumentSelectionContext>
			<Text size="sm" tone="muted">
				The same table drawn with Text:
			</Text>
			<View
				onLayout={(event) => {
					const height = event.nativeEvent.layout.height;
					setHeights((previous) => ({ ...previous, text: height }));
				}}
			>
				<SelectableBlockContext value={null}>
					<NodeList nodes={nodes} />
				</SelectableBlockContext>
			</View>
			<Text size="sm" testID={`table-check-${cells}`}>
				{`${cells} cells (${cells > EAGER_CELLS ? "body cells on a long press" : "every cell native"}): selectable ${round(heights.selectable)} pt, Text ${round(heights.text)} pt, difference ${round(heights.selectable - heights.text)} pt; ${timing ? `${timing.reports} native size reports, the last ${round(timing.last - timing.start)} ms after the first draw` : "no native size report yet"}`}
			</Text>
		</View>
	);
}

/**
 * The table half of the selection check: a small table whose cells are all native, and, on
 * request, a large one whose body cells become native on a long press.
 */
export function TableSelectionCheck() {
	const [anchor, setAnchor] = useState<AnchorFields | null>(null);
	const [large, setLarge] = useState(false);
	return (
		<View>
			<TableSample table={SMALL} onAnchor={setAnchor} />
			<Pressable onPress={() => setLarge((previous) => !previous)} className="py-2">
				<Text size="sm" tone="accent">
					{large ? "Hide the large table" : "Show the large table (6 × 40)"}
				</Text>
			</Pressable>
			{large ? <TableSample table={LARGE} onAnchor={setAnchor} /> : null}
			<Text size="sm" testID="table-check-anchor">
				{anchor
					? `Last Comment in a cell: heading ${JSON.stringify(anchor.heading)}, block ${JSON.stringify(anchor.block)}, quote ${JSON.stringify(anchor.quote)}`
					: "Select text in a cell and choose Comment: the quote it would store shows here."}
			</Text>
		</View>
	);
}
