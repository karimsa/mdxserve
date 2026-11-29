import { describe, expect, it } from "@jest/globals";
import * as fc from "fast-check";
import { normalizeText, resolveAnchor } from "@mdxserve/client/comments/anchor";
import { collectTreeBlocks } from "@mdxserve/client/comments/tree-blocks";
import type { DocumentTree, InlineNode } from "@mdxserve/client/document/tree-types";
import {
	anchorFromSelection,
	blockRuns,
	blockSelectionText,
	type BlockText,
} from "../src/selection/block-runs";

/*
 * Over generated Markdown tables: any selection inside one head or body cell becomes the anchor
 * the web would make from the same characters of that `th` or `td`, and resolves exactly, on
 * that cell or on the earlier block the shared resolver finds first, as on the web.
 */

const WORDS = ["a", "b", "word", " ", "  ", "1", "22", "é", "👋🏽", ",", "-"];

const value = fc
	.array(fc.constantFrom(...WORDS), { minLength: 1, maxLength: 5 })
	.map((parts) => parts.join(""));

const leaf: fc.Arbitrary<InlineNode> = fc.oneof(
	{ weight: 4, arbitrary: value.map((text) => ({ type: "text", value: text }) as InlineNode) },
	{
		weight: 1,
		arbitrary: value.map((text) => ({ type: "inlineCode", value: text }) as InlineNode),
	},
);

const inline: fc.Arbitrary<InlineNode> = fc.oneof(
	{ weight: 3, arbitrary: leaf },
	{
		weight: 2,
		arbitrary: fc
			.tuple(
				fc.constantFrom("strong", "emphasis", "link"),
				fc.array(leaf, { minLength: 1, maxLength: 2 }),
			)
			.map(([type, children]) =>
				type === "link"
					? ({ type, href: "https://example.com/", title: null, children } as InlineNode)
					: ({ type, children } as InlineNode),
			),
	},
);

const cell = fc.array(inline, { minLength: 1, maxLength: 3 });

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
				id: "head",
				level: 1,
				heading: [{ type: "text", value: "§" }],
				children: [
					{ type: "table", id: "t", persist: false, align: head.map(() => null), head, rows },
				],
			},
		],
	} as unknown as DocumentTree;
}

describe("a selection in a table cell", () => {
	it("becomes the web's anchor for the same characters of that cell, and resolves exactly", () => {
		fc.assert(
			fc.property(table, fc.nat(), fc.nat(), fc.nat(), ({ head, rows }, pick, one, two) => {
				const blocks = collectTreeBlocks(documentOf(head, rows));
				const cells = blocks.blocks
					.map((block, position) => ({ block, position }))
					.filter(({ block }) => block.kind === "cell");
				expect(cells).toHaveLength(head.length * (rows.length + 1));
				const { block, position } = cells[pick % cells.length];
				const text = blockRuns(block.key as InlineNode[], block, {
					marksOf: () => undefined,
					activeThread: null,
				}) as BlockText;
				expect(text).not.toBeNull();
				const length = text.text.length;
				const start = Math.min(one % (length + 1), two % (length + 1));
				const end = Math.max(one % (length + 1), two % (length + 1));
				fc.pre(start < end);
				const result = anchorFromSelection(
					blockSelectionText(text),
					blocks.descriptions,
					position,
					{
						start,
						end,
						text: text.text.slice(start, end),
					},
				);
				// The web's text of the same characters: the shown text, all of which the web has.
				const quote = normalizeText(text.text.slice(start, end));
				if (quote === "") {
					expect(result.kind).toBe("refused");
					return;
				}
				expect(result).toMatchObject({ kind: "ok", anchor: { heading: "§", quote } });
				if (result.kind !== "ok") return;
				const resolution = resolveAnchor(result.anchor, blocks.index);
				expect(resolution.state).toBe("exact");
				if (resolution.state !== "exact") return;
				// This cell, or an earlier block the shared resolver (the web's too) finds first.
				expect(resolution.block).toBeLessThanOrEqual(position);
				expect(blocks.blocks[resolution.block].text.slice(resolution.start, resolution.end)).toBe(
					quote,
				);
			}),
			{ numRuns: 500 },
		);
	});
});
