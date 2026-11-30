import { describe, expect, it } from "@jest/globals";
import * as fc from "fast-check";
import { captureAnchor, normalizeText, resolveAnchor } from "@mdxserve/client/comments/anchor";
import { resolveThread } from "@mdxserve/client/comments/cells";
import { collectTreeBlocks } from "@mdxserve/client/comments/tree-blocks";
import type { DocumentTree, InlineNode } from "@mdxserve/client/document/tree-types";
import { cellMenuItems } from "@mdxserve/ui/data-table/cell-menu";
import {
	byteUnits,
	formatValue,
	parseBound,
	unitFactor,
	type Column,
} from "@mdxserve/ui/data-table/model";
import {
	DECIMAL_PLACES,
	roundsToNonZero,
	type TableNumbers,
} from "@mdxserve/ui/data-table/number-display";
import { cellCommentAnchor } from "../src/table-menu/cell-anchor";

/*
 * The menu of any cell is decided by its column and value: its first item copies exactly what
 * the table shows, and every other copy item is a form of the same value that reads back to it.
 * A comment on a whole Markdown cell, header or body, anchors on its row and column and is
 * found on that cell; for an older server it anchors as the web's selection of the whole cell
 * does, and resolves exactly.
 */

/** Any Tables setting a reader can choose. */
const display = fc.record({ round: fc.boolean(), places: fc.constantFrom(...DECIMAL_PLACES) });

const finite = fc.double({ min: -1e9, max: 1e9, noNaN: true, noDefaultInfinity: true });

const typed = fc.oneof(
	fc.record({
		column: fc.constant<Column>({ key: "k", label: "L", type: "number" }),
		value: finite,
	}),
	fc.record({
		column: fc.constantFrom<Column>(
			{ key: "k", label: "L", type: "currency", currency: "USD" },
			{ key: "k", label: "L", type: "currency", currency: "EUR" },
		),
		value: finite,
	}),
	fc.record({
		column: fc.constant<Column>({ key: "k", label: "L", type: "percent" }),
		value: finite,
	}),
	fc.record({
		column: fc.constant<Column>({ key: "k", label: "L", type: "time", unit: "ms" }),
		value: fc.integer({ min: 0, max: 10_000_000 }),
		unit: fc.constantFrom("ms", "s", "m", "h"),
	}),
	fc.record({
		column: fc.constant<Column>({ key: "k", label: "L", type: "bytes", unit: "B" }),
		value: fc.integer({ min: 0, max: 10_000_000_000 }),
		unit: fc.constantFrom("B", "KB", "MB", "GB"),
	}),
);

describe("cellMenuItems over generated cells", () => {
	it("copies exactly what the table shows first, and each other form reads back to the value", () => {
		fc.assert(
			fc.property(
				typed,
				display,
				(
					{ column, value, unit }: { column: Column; value: number; unit?: string },
					numbers: TableNumbers,
				) => {
					const items = cellMenuItems({ column, value, unit, display: numbers });
					expect(items[0]).toMatchObject({
						title: "Copy text",
						action: { kind: "copy", text: formatValue(value, column, unit, numbers).trim() },
					});
					const copies = items.map((item) =>
						item.action.kind === "copy" ? item.action.text : null,
					);
					if (column.type === "time" || column.type === "bytes") {
						// A unit is offered exactly when the value is something in it at the places
						// (2 with rounding off), and always in the column's unit and the one shown;
						// smallest first, each converting back to the value: within the 12 significant
						// digits the column's own unit is written with, and the 6 another unit is.
						const places = numbers.round ? numbers.places : 2;
						const units = (column.type === "time" ? ["ms", "s", "m", "h", "d"] : byteUnits).filter(
							(candidate) =>
								candidate === column.unit ||
								candidate === (unit ?? column.unit) ||
								roundsToNonZero(
									(value * unitFactor(column.type as "time", column.unit)) /
										unitFactor(column.type as "time", candidate),
									places,
								),
						);
						expect(items.slice(1).map((item) => item.subtitle?.split(" ")[1])).toEqual(units);
						for (const item of items.slice(1)) {
							expect(item.action).toEqual({ kind: "copy", text: item.subtitle });
							const [number, shownUnit] = item.subtitle!.split(" ");
							expect(number).toMatch(/^-?\d+(?:\.\d+)?$/);
							const back =
								(Number(number) * unitFactor(column.type, shownUnit)) /
								unitFactor(column.type, column.unit);
							const digits = shownUnit === column.unit ? 1e-11 : 5e-6;
							expect(Math.abs(back - value)).toBeLessThanOrEqual(Math.abs(value) * digits);
						}
						return;
					}
					expect(new Set(copies).size).toBe(copies.length);
					for (const item of items.slice(1)) {
						expect(item.action.kind).toBe("copy");
						if (item.action.kind !== "copy") continue;
						expect(item.subtitle).toBe(item.action.text);
						const raw = item.action.text;
						if (item.title === "Copy percentage" && column.type === "percent")
							// The percentage as shown: the shown text without its sign or grouping.
							expect(raw).toBe(formatValue(value, column).replace(/[%,]/g, ""));
						// Equal as numbers (`String(-0)` is "0").
						else if (item.title === "Copy fraction" || item.title === "Copy number")
							expect(Number(raw) === value).toBe(true);
						else expect(parseBound(raw, column) === value).toBe(true);
					}
				},
			),
			{ numRuns: 600 },
		);
	});
});

const WORDS = ["a", "word", " ", "  ", "1", "é", "👋🏽", "Alpha"];
const value = fc
	.array(fc.constantFrom(...WORDS), { minLength: 1, maxLength: 4 })
	.map((parts) => parts.join(""));
const leaf = fc.oneof(
	value.map((text) => ({ type: "text", value: text }) as InlineNode),
	value.map((text) => ({ type: "inlineCode", value: text }) as InlineNode),
	fc.tuple(fc.constantFrom("strong", "link"), value).map(([type, text]) =>
		type === "link"
			? ({
					type,
					href: "https://example.com/",
					title: null,
					children: [{ type: "text", value: text }],
				} as InlineNode)
			: ({ type, children: [{ type: "text", value: text }] } as InlineNode),
	),
);
const cell = fc.array(leaf, { minLength: 1, maxLength: 3 });
const table = fc.integer({ min: 1, max: 3 }).chain((columns) =>
	fc.record({
		head: fc.array(cell, { minLength: columns, maxLength: columns }),
		rows: fc.array(fc.array(cell, { minLength: columns, maxLength: columns }), {
			minLength: 1,
			maxLength: 3,
		}),
	}),
);

function documentOf(head: InlineNode[][], rows: InlineNode[][][]): DocumentTree {
	return {
		schemaVersion: 1,
		metadata: { openGraph: [] },
		toc: [],
		children: [
			{
				type: "section",
				id: "s",
				level: 1,
				heading: [{ type: "text", value: "§" }],
				children: [
					{ type: "table", id: "t", persist: false, align: head.map(() => null), head, rows },
				],
			},
		],
	} as unknown as DocumentTree;
}

/** The cell a pick names: a header cell first, then the body cells row by row. */
function cellAt(head: InlineNode[][], rows: InlineNode[][][], pick: number) {
	const cells = [...head, ...rows.flat()];
	const at = pick % cells.length;
	const place =
		at < head.length
			? { row: null, column: at }
			: {
					row: Math.floor((at - head.length) / head.length),
					column: (at - head.length) % head.length,
				};
	return { chosen: cells[at], place: { table: "t", ...place, written: true } };
}

describe("a comment on a whole Markdown cell", () => {
	it("anchors on its row and column and is found on that cell, unchanged", () => {
		fc.assert(
			fc.property(table, fc.nat(), ({ head, rows }, pick) => {
				const blocks = collectTreeBlocks(documentOf(head, rows));
				const { chosen, place } = cellAt(head, rows, pick);
				const anchor = cellCommentAnchor(blocks, place, true);
				const text = normalizeText(blocks.blocks[blocks.positionOf(chosen)!].nodes.join(""));
				if (text === "") {
					expect(anchor).toBeNull();
					return;
				}
				expect(anchor?.cell).toBeDefined();
				expect(anchor).toMatchObject({ heading: "§", quote: text.slice(0, 500).trimEnd() });
				expect(resolveThread(anchor!, blocks.index)).toMatchObject({
					state: "cell",
					table: "t",
					row: place.row,
					column: place.column,
					changed: false,
				});
			}),
			{ numRuns: 300 },
		);
	});

	it("is the web's anchor for a selection of the whole cell on an older server, and resolves exactly", () => {
		fc.assert(
			fc.property(table, fc.nat(), ({ head, rows }, pick) => {
				const blocks = collectTreeBlocks(documentOf(head, rows));
				const { chosen, place } = cellAt(head, rows, pick);
				const position = blocks.positionOf(chosen);
				expect(position).toBeDefined();
				const block = blocks.blocks[position!];
				const anchor = cellCommentAnchor(blocks, place, false);
				const text = normalizeText(block.nodes.join(""));
				if (text === "") {
					expect(anchor).toBeNull();
					return;
				}
				// The web selects from the start of the cell's first text to the end of its last.
				const last = block.nodes.length - 1;
				expect(anchor).toEqual(
					captureAnchor(blocks.descriptions, {
						blockIndex: position!,
						start: { node: 0, offset: 0 },
						end: { node: last, offset: block.nodes[last].length },
					}),
				);
				expect(anchor).toMatchObject({ heading: "§", quote: text.slice(0, 500).trimEnd() });
				const resolution = resolveAnchor(anchor!, blocks.index);
				expect(resolution.state).toBe("exact");
				if (resolution.state !== "exact") return;
				expect(resolution.block).toBeLessThanOrEqual(position!);
				expect(blocks.blocks[resolution.block].text.slice(resolution.start, resolution.end)).toBe(
					anchor!.quote,
				);
				// The app marks the whole cell it lands in.
				expect(resolveThread(anchor!, blocks.index).state).toBe("cell");
			}),
			{ numRuns: 500 },
		);
	});
});
