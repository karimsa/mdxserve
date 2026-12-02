import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import {
	captureAnchor,
	mapNormalizedRange,
	resolveAnchor,
	type Resolution,
} from "../comments/anchor";
import { cellAnchorFields, cellUpgrade, resolveThread } from "../comments/cells";
import { highlightsOf } from "../comments/highlights";
import { collectTreeBlocks } from "../comments/tree-blocks";
import type { BlockNode, DocumentTree } from "../document/tree-types";
import { treeArbitrary } from "./comments-tree-arbitrary";

/** The generated tree with every table given an id of its own, as a parsed document has. */
function uniqueTableIds(tree: DocumentTree): DocumentTree {
	let count = 0;
	const visit = (node: unknown): unknown => {
		if (Array.isArray(node)) return node.map(visit);
		if (typeof node !== "object" || node === null) return node;
		const copy: Record<string, unknown> = {};
		for (const [key, value] of Object.entries(node)) copy[key] = visit(value);
		if (copy.type === "table") copy.id = `markdown-table-v2-${count++}`;
		return copy;
	};
	return visit(tree) as DocumentTree;
}

const valueText = fc.constantFrom("Search", "Billing", "", "12", "1.5", "Auth  x", "é");
/** A DataTable with its rows drawn from a few values, so ids repeat and cells are empty. */
const dataTableArbitrary = fc
	.array(fc.tuple(valueText, valueText, fc.oneof(fc.integer(), fc.constant(null))), {
		maxLength: 5,
	})
	.map(
		(rows): BlockNode =>
			({
				type: "component",
				id: "builtin",
				name: "DataTable",
				props: {
					columns: [
						{ key: "name", label: "Name", type: "text" },
						{ key: "note", label: "Note", type: "text" },
						{ key: "count", label: "Count", type: "number" },
					],
					data: rows.map(([name, note, count]) => ({ name, note, count })),
				},
				children: [],
			}) as BlockNode,
	);

const documents = fc
	.tuple(treeArbitrary, dataTableArbitrary)
	.map(([tree, builtin]) => uniqueTableIds({ ...tree, children: [...tree.children, builtin] }));

describe("resolveThread properties", () => {
	it("finds the cell every filled cell's anchor was made on, unchanged", () => {
		fc.assert(
			fc.property(documents, (tree) => {
				const blocks = collectTreeBlocks(tree);
				for (const table of blocks.tables)
					for (let row = -1; row < table.model.rows.length; row++)
						for (let column = 0; column < table.model.columns.length; column++) {
							const at = row === -1 ? null : row;
							const anchor = cellAnchorFields(table, at, column);
							const value =
								at === null
									? table.model.columns[column].label
									: table.model.rows[at].cells[column];
							if (value === "") {
								expect(anchor).toBeNull();
								continue;
							}
							expect(anchor).not.toBeNull();
							expect(resolveThread(anchor!, blocks.index)).toMatchObject({
								state: "cell",
								table: table.model.id,
								row: at,
								column,
								changed: false,
							});
						}
			}),
		);
	});

	it("answers as resolveAnchor does, except that text in a table cell highlights that whole cell", () => {
		fc.assert(
			fc.property(documents, fc.nat(), fc.nat(), fc.nat(), (tree, blockSeed, aSeed, bSeed) => {
				const blocks = collectTreeBlocks(tree);
				const candidates = blocks.blocks.flatMap((block, position) =>
					block.text.trim() ? [position] : [],
				);
				fc.pre(candidates.length > 0);
				const blockIndex = candidates[blockSeed % candidates.length];
				const { text, nodes } = blocks.blocks[blockIndex];
				const start = aSeed % text.length;
				const end = start + 1 + (bSeed % (text.length - start));
				const range = mapNormalizedRange(nodes, start, end);
				fc.pre(range !== null);
				const anchor = captureAnchor(blocks.descriptions, { blockIndex, ...range! });
				fc.pre(anchor !== null);
				const textAnswer = resolveAnchor(anchor!, blocks.index);
				const answer = resolveThread(anchor!, blocks.index);
				const landed =
					textAnswer.state === "exact" || textAnswer.state === "block" ? textAnswer.block : -1;
				const cell = blocks.tables.flatMap((table) =>
					[...table.cells].flatMap(([key, position]) =>
						position === landed ? [{ table, key }] : [],
					),
				)[0];
				if (!cell) {
					expect(answer).toEqual(textAnswer);
					expect(cellUpgrade(anchor!, answer, blocks.index)).toBeUndefined();
					return;
				}
				const [row, column] = cell.key.split(":").map(Number);
				expect(answer).toEqual({
					state: "cell",
					block: landed,
					table: cell.table.model.id,
					row: row === -1 ? null : row,
					column,
					changed: false,
				});
				// Its upgrade, when the cell has a value, is found on the same cell.
				const upgrade = cellUpgrade(anchor!, answer, blocks.index);
				if (upgrade) {
					const upgraded = {
						heading: anchor!.heading,
						block: upgrade.value,
						quote: upgrade.value,
						cell: upgrade.cell,
					};
					expect(resolveThread(upgraded, blocks.index)).toMatchObject({
						state: "cell",
						table: cell.table.model.id,
						row: row === -1 ? null : row,
						column,
					});
				}
			}),
		);
	});

	it("never puts a text highlight on a table cell's text", () => {
		fc.assert(
			fc.property(documents, (tree) => {
				const blocks = collectTreeBlocks(tree);
				const resolutions = new Map<string, Resolution>();
				blocks.blocks.forEach((block, position) => {
					const anchor = captureAnchor(blocks.descriptions, {
						blockIndex: position,
						start: { node: 0, offset: 0 },
						end: null,
					});
					if (anchor) resolutions.set(String(position), resolveThread(anchor, blocks.index));
				});
				const cellSources = new Set(
					blocks.tables.flatMap((table) =>
						[...table.cells.values()].flatMap((position) => blocks.blocks[position].sources),
					),
				);
				for (const source of highlightsOf(blocks, resolutions).keys())
					expect(cellSources.has(source)).toBe(false);
			}),
		);
	});
});
