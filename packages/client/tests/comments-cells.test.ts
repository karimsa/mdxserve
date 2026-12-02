import { describe, expect, it } from "vitest";
import { captureAnchor, resolveAnchor, type AnchorFields } from "../comments/anchor";
import { cellAnchorFields, cellLabel, cellUpgrade, resolveThread } from "../comments/cells";
import { highlightsOf } from "../comments/highlights";
import { collectTreeBlocks } from "../comments/tree-blocks";
import type { BlockNode, DocumentTree, InlineNode } from "../document/tree-types";

const text = (value: string): InlineNode => ({ type: "text", value });

function markdown(id: string, head: string[], rows: string[][]): BlockNode {
	return {
		type: "table",
		id,
		persist: true,
		align: head.map(() => null),
		head: head.map((label) => [text(label)]),
		rows: rows.map((row) => row.map((value) => [text(value)])),
	};
}

function dataTable(
	id: string,
	data: Record<string, string | number | null>[],
	rowKey = "service",
): BlockNode {
	return {
		type: "component",
		id,
		name: "DataTable",
		props: {
			rowKey,
			columns: [
				{ key: "service", label: "Service", type: "text" },
				{ key: "cost", label: "Monthly cost", type: "currency", currency: "USD" },
				{ key: "requests", label: "Requests", type: "number" },
			],
			data,
		},
		children: [],
	} as BlockNode;
}

function section(heading: string, ...children: BlockNode[]): BlockNode {
	return { type: "section", id: heading, level: 2, heading: [text(heading)], children };
}

function tree(...children: BlockNode[]): DocumentTree {
	return { schemaVersion: 1, metadata: { openGraph: [] }, toc: [], children };
}

const ROWS = [
	["Search", "1500ms", "12000"],
	["Billing", "250ms", "40"],
	["Auth", "90ms", "7"],
];
const SERVICES = [
	{ service: "Search", cost: 1234.5, requests: 12000 },
	{ service: "Billing", cost: 80, requests: 40 },
];

describe("collectTreeBlocks().tables", () => {
	it("lists each Markdown table and DataTable with its model, first block, cells and section", () => {
		const table = markdown("markdown-table-v2-abc", ["Service", "Mean", "Requests"], ROWS);
		const builtin = dataTable("costs", SERVICES);
		const blocks = collectTreeBlocks(
			tree(section("Timings", { type: "paragraph", children: [text("Intro")] }, table, builtin)),
		);
		expect(blocks.tables.map((entry) => entry.model.id)).toEqual([
			"markdown-table-v2-abc",
			"costs",
		]);
		const [first, second] = blocks.tables;
		expect(first.heading).toBe("Timings");
		// The heading and the paragraph come first; then 3 header cells and 9 body cells.
		expect(first.block).toBe(2);
		expect(first.cells.get("-1:0")).toBe(2);
		expect(first.cells.get("0:1")).toBe(6);
		expect(blocks.blocks[first.cells.get("2:2")!].text).toBe("7");
		// A section's child is a list row of its own.
		expect(first.container).toBe(table);
		expect(second.container).toBe(builtin);
		// A DataTable has no blocks: its first block is where the walk was.
		expect(second.block).toBe(blocks.blocks.length);
		expect(second.cells.size).toBe(0);
		expect(second.model.rows.map((row) => row.id)).toEqual(["Search", "Billing"]);
		expect(blocks.index.tables).toBe(blocks.tables);
	});

	it("leaves out a DataTable whose props it cannot read", () => {
		const broken = { ...dataTable("broken", SERVICES), props: { columns: "nope" } } as BlockNode;
		expect(collectTreeBlocks(tree(broken)).tables).toEqual([]);
	});
});

describe("resolveThread", () => {
	const table = markdown("markdown-table-v2-abc", ["Service", "Mean", "Requests"], ROWS);
	const builtin = dataTable("costs", SERVICES);
	const doc = tree(section("Timings", table, builtin));
	const blocks = collectTreeBlocks(doc);
	const [markdownTable, costs] = blocks.tables;

	it("finds a cell anchor on its cell after its table's rows are reordered", () => {
		const anchor = cellAnchorFields(markdownTable, 1, 1)!;
		expect(anchor).toMatchObject({ heading: "Timings", block: "250ms", quote: "250ms" });
		expect(anchor.cell?.row).toEqual({ id: "Billing", occurrence: 1, index: 1 });
		const reordered = collectTreeBlocks(
			tree(
				section(
					"Timings",
					markdown(
						"markdown-table-v2-abc",
						["Service", "Mean", "Requests"],
						[ROWS[2], ROWS[1], ROWS[0]],
					),
				),
			),
		);
		expect(resolveThread(anchor, reordered.index)).toEqual({
			state: "cell",
			block: reordered.tables[0].cells.get("1:1"),
			table: "markdown-table-v2-abc",
			row: 1,
			column: 1,
			changed: false,
		});
	});

	it("finds a DataTable cell and header, and says when the value changed", () => {
		const cell = cellAnchorFields(costs, 0, 1)!;
		expect(cell.quote).toBe("1234.5");
		expect(resolveThread(cell, blocks.index)).toMatchObject({
			state: "cell",
			table: "costs",
			row: 0,
			column: 1,
			changed: false,
		});
		const edited = collectTreeBlocks(
			tree(section("Timings", dataTable("costs", [{ ...SERVICES[0], cost: 99 }, SERVICES[1]]))),
		);
		expect(resolveThread(cell, edited.index)).toMatchObject({ state: "cell", changed: true });
		const header = cellAnchorFields(costs, null, 2)!;
		expect(header.cell?.row).toBeUndefined();
		expect(resolveThread(header, blocks.index)).toMatchObject({
			state: "cell",
			row: null,
			column: 2,
		});
	});

	it("shows a thread on its table when the row is gone, else on the section or detached", () => {
		const cell = cellAnchorFields(costs, 1, 1)!;
		const without = collectTreeBlocks(tree(section("Timings", dataTable("costs", [SERVICES[0]]))));
		expect(resolveThread(cell, without.index)).toEqual({
			state: "table",
			block: without.tables[0].block,
			table: "costs",
		});
		// The table is gone: its section, never a paragraph that holds "80".
		const gone = collectTreeBlocks(
			tree(section("Timings", { type: "paragraph", children: [text("80")] })),
		);
		expect(resolveThread(cell, gone.index)).toEqual({ state: "section", block: 0 });
		expect(resolveThread(cell, collectTreeBlocks(tree()).index)).toEqual({ state: "detached" });
	});

	it("highlights the whole cell a text anchor lands in, and leaves text elsewhere as it was", () => {
		const position = markdownTable.cells.get("0:0")!;
		const inCell = captureAnchor(blocks.descriptions, {
			blockIndex: position,
			start: { node: 0, offset: 1 },
			end: { node: 0, offset: 3 },
		})!;
		expect(inCell.quote).toBe("ea");
		expect(resolveThread(inCell, blocks.index)).toEqual({
			state: "cell",
			block: position,
			table: "markdown-table-v2-abc",
			row: 0,
			column: 0,
			changed: false,
		});
		const outside = { heading: null, block: "elsewhere", quote: "elsewhere" };
		expect(resolveThread(outside, blocks.index)).toEqual(resolveAnchor(outside, blocks.index));
		// No tables in the index: the text answer alone.
		const { tables: _, ...textOnly } = blocks.index;
		expect(resolveThread(inCell, textOnly)).toEqual(resolveAnchor(inCell, textOnly));
	});

	it("finds a text anchor by the cell's value as written where the cell shows another text", () => {
		const position = markdownTable.cells.get("0:1")!;
		// The web's index, whose cell shows the converted duration.
		const shown = {
			...blocks.index,
			blocks: blocks.index.blocks.map((block, index) =>
				index === position ? { ...block, text: "1.5 s" } : block,
			),
		};
		const anchor = { heading: "Timings", block: "1500ms", quote: "1500ms" };
		expect(resolveThread(anchor, shown)).toMatchObject({ state: "cell", row: 0, column: 1 });
	});

	it("puts no text highlights in table cells", () => {
		const position = markdownTable.cells.get("1:0")!;
		const anchor = captureAnchor(blocks.descriptions, {
			blockIndex: position,
			start: { node: 0, offset: 0 },
			end: null,
		})!;
		const highlights = highlightsOf(
			blocks,
			new Map([["thread", resolveThread(anchor, blocks.index)]]),
		);
		expect(highlights.size).toBe(0);
	});
});

describe("cellUpgrade and cellLabel", () => {
	const doc = tree(
		section(
			"Timings",
			markdown("markdown-table-v2-abc", ["Service", "Mean", "Requests"], ROWS),
			dataTable("costs", SERVICES),
		),
	);
	const blocks = collectTreeBlocks(doc);
	const [markdownTable, costs] = blocks.tables;
	const legacy: AnchorFields = { heading: "Timings", block: "Billing", quote: "ill" };

	it("upgrades a text anchor found on a cell to that cell's anchor and value", () => {
		const resolution = resolveThread(legacy, blocks.index);
		expect(cellUpgrade(legacy, resolution, blocks.index)).toEqual({
			cell: cellAnchorFields(markdownTable, 1, 0)!.cell,
			value: "Billing",
		});
	});

	it("never upgrades a cell anchor, nor a thread not on a cell", () => {
		const anchor = cellAnchorFields(costs, 0, 1)!;
		expect(cellUpgrade(anchor, resolveThread(anchor, blocks.index), blocks.index)).toBeUndefined();
		const prose: AnchorFields = { heading: null, block: "x", quote: "x" };
		expect(cellUpgrade(prose, { state: "section", block: -1 }, blocks.index)).toBeUndefined();
	});

	it("names the cell by its row and column, or a header by its column", () => {
		const cell = cellAnchorFields(costs, 0, 1)!;
		expect(cellLabel(cell, undefined, null)).toBe("Search · Monthly cost");
		expect(cellLabel(cellAnchorFields(costs, null, 1)!, undefined, null)).toBe(
			"Monthly cost · column header",
		);
		expect(cellLabel(legacy, resolveThread(legacy, blocks.index), blocks.index)).toBe(
			"Billing · Service",
		);
		expect(cellLabel({ heading: null, block: "x", quote: "x" }, undefined, blocks.index)).toBe(
			null,
		);
	});

	it("names a row with an empty id by its position", () => {
		const blank = collectTreeBlocks(
			tree(markdown("markdown-table-v2-blank", ["Name", "Value"], [["", "3"]])),
		);
		expect(cellLabel(cellAnchorFields(blank.tables[0], 0, 1)!, undefined, null)).toBe(
			"Row 1 · Value",
		);
	});

	it("takes no anchor for an empty cell", () => {
		const blank = collectTreeBlocks(
			tree(markdown("markdown-table-v2-blank", ["Name", "Value"], [["Alpha", ""]])),
		);
		expect(cellAnchorFields(blank.tables[0], 0, 1)).toBeNull();
	});
});
