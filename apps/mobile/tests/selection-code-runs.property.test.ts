import { describe, expect, it } from "@jest/globals";
import * as fc from "fast-check";
import {
	captureAnchor,
	MAX_ANCHOR_TEXT,
	normalizeText,
	resolveAnchor,
} from "@mdxserve/client/comments/anchor";
import type { Highlight } from "@mdxserve/client/comments/highlights";
import { collectTreeBlocks } from "@mdxserve/client/comments/tree-blocks";
import type { DocumentTree } from "@mdxserve/client/document/tree-types";
import { anchorFromSelection } from "../src/selection/block-runs";
import type { CodeColor, CodeRun } from "@mdxserve/client/document/code-runs";
import { codeSelectionText, selectionCodeRuns } from "../src/selection/code-runs";

/*
 * Over generated code blocks: the runs show the value unit for unit whatever the tokens and
 * highlights, and any selection becomes the anchor the web would make from the same characters of
 * the `pre`, which resolves exactly.
 */

/** Characters that test the identity map: whitespace of every kind, line breaks, surrogate
 * pairs, a combining mark, CJK and a no-break space. */
const CHARACTERS = [
	"\t",
	" ",
	"  ",
	"\n",
	"\n\n",
	"\r\n",
	"a",
	"b",
	"=",
	"{",
	"👋🏽",
	"é",
	"漢字",
	" ",
];

const value = fc
	.array(fc.constantFrom(...CHARACTERS), { minLength: 0, maxLength: 12 })
	.map((parts) => parts.join(""));

const COLORS: CodeColor[] = [
	"plain",
	"comment",
	"punct",
	"keyword",
	"string",
	"number",
	"function",
	"tag",
	"attr",
];

/** Tokens made by cutting the value at random points, with random colours and flags. */
function tokensOf(source: string): fc.Arbitrary<CodeRun[] | null> {
	const tokens = fc
		.array(fc.nat({ max: source.length }), { maxLength: 6 })
		.chain((cuts) => {
			const edges = [...new Set([0, ...cuts, source.length])].sort((left, right) => left - right);
			const pieces = edges.slice(1).map((end, index) => source.slice(edges[index], end));
			return fc.tuple(
				...pieces.map((text) =>
					fc.record({
						text: fc.constant(text),
						color: fc.constantFrom(...COLORS),
						bold: fc.constantFrom(true as const, undefined),
						italic: fc.constantFrom(true as const, undefined),
						underline: fc.constantFrom(true as const, undefined),
					}),
				),
			);
		})
		.map((runs) =>
			runs.map((run) => {
				const token: CodeRun = { text: run.text, color: run.color };
				if (run.bold) token.bold = true;
				if (run.italic) token.italic = true;
				if (run.underline) token.underline = true;
				return token;
			}),
		);
	return fc.option(tokens, { nil: null });
}

function highlightsOf(source: string): fc.Arbitrary<Highlight[]> {
	return fc.array(
		fc
			.tuple(
				fc.nat({ max: source.length }),
				fc.nat({ max: source.length }),
				fc.constantFrom("one", "two"),
			)
			.map(([one, two, threadId]) => ({
				start: Math.min(one, two),
				end: Math.max(one, two),
				threadId,
			})),
		{ maxLength: 3 },
	);
}

const block = value.chain((source) =>
	fc.record({
		source: fc.constant(source),
		tokens: tokensOf(source),
		highlights: highlightsOf(source),
		active: fc.constantFrom("one", "two", null),
		one: fc.nat({ max: source.length }),
		two: fc.nat({ max: source.length }),
	}),
);

/** A section whose first block is a paragraph of `before` and whose second is the code block. */
function documentOf(source: string, before: string): DocumentTree {
	return {
		schemaVersion: 1,
		metadata: { openGraph: [] },
		toc: [],
		children: [
			{
				type: "section",
				id: "s",
				level: 2,
				heading: [{ type: "text", value: "§" }],
				children: [
					{ type: "paragraph", children: [{ type: "text", value: before }] },
					{ type: "code", lang: "ts", meta: null, title: null, value: source },
				],
			},
		],
	} as unknown as DocumentTree;
}

describe("selectionCodeRuns over generated blocks", () => {
	it("shows the value unit for unit, whatever the tokens and highlights", () => {
		fc.assert(
			fc.property(block, ({ source, tokens, highlights, active }) => {
				const runs = selectionCodeRuns(source, tokens, highlights, active);
				expect(runs.map((run) => run.text).join("")).toBe(source);
				for (const run of runs) expect(run.text).not.toBe("");
			}),
			{ numRuns: 600 },
		);
	});

	it("keeps each token's style on every unit it covers", () => {
		fc.assert(
			fc.property(block, ({ source, tokens, highlights, active }) => {
				fc.pre(tokens !== null);
				const runs = selectionCodeRuns(source, tokens, highlights, active);
				// The colour of every UTF-16 unit, from the tokens and from the runs.
				const unitColors = (list: readonly { text: string; color: string }[]) =>
					list.flatMap(({ text, color }) => Array.from({ length: text.length }, () => color));
				expect(unitColors(runs)).toEqual(unitColors(tokens ?? []));
			}),
			{ numRuns: 300 },
		);
	});
});

describe("a selection in a code block", () => {
	it("becomes the web's anchor for the same characters, and resolves exactly", () => {
		fc.assert(
			fc.property(block, fc.constantFrom("before", "a", ""), ({ source, one, two }, before) => {
				const start = Math.min(one, two);
				const end = Math.max(one, two);
				fc.pre(start < end);
				const tree = documentOf(source, before);
				const blocks = collectTreeBlocks(tree);
				const position = blocks.blocks.findIndex((candidate) => candidate.kind === "code");
				const result = anchorFromSelection(
					codeSelectionText(source),
					blocks.descriptions,
					position,
					{
						start,
						end,
						text: source.slice(start, end),
					},
				);
				const quote = normalizeText(source.slice(start, end)).slice(0, MAX_ANCHOR_TEXT).trimEnd();
				if (quote === "") {
					expect(result.kind).toBe("refused");
					return;
				}
				// What the web's captureSelection makes from the same characters of the `pre`.
				const web = captureAnchor(blocks.descriptions, {
					blockIndex: position,
					start: { node: 0, offset: start },
					end: { node: 0, offset: end },
				});
				expect(result).toEqual({ kind: "ok", anchor: web });
				expect(result).toMatchObject({ anchor: { heading: "§", quote } });
				if (result.kind !== "ok") return;
				const resolution = resolveAnchor(result.anchor, blocks.index);
				expect(resolution.state).toBe("exact");
				if (resolution.state !== "exact") return;
				// The code block, or an earlier block with the same text, as the web would find.
				expect(resolution.block).toBeLessThanOrEqual(position);
				expect(blocks.blocks[resolution.block].text.slice(resolution.start, resolution.end)).toBe(
					quote,
				);
			}),
			{ numRuns: 600 },
		);
	});

	it("never throws on a reported text that does not match its offsets", () => {
		fc.assert(
			fc.property(
				block,
				fc.string(),
				fc.integer(),
				fc.integer(),
				({ source }, reported, start, end) => {
					const blocks = collectTreeBlocks(documentOf(source, "before"));
					const position = blocks.blocks.findIndex((candidate) => candidate.kind === "code");
					const result = anchorFromSelection(
						codeSelectionText(source),
						blocks.descriptions,
						position,
						{
							start,
							end,
							text: reported,
						},
					);
					if (result.kind === "ok" && source.slice(start, end) !== reported)
						expect(result.anchor.quote).toBe(normalizeText(reported));
				},
			),
			{ numRuns: 400 },
		);
	});
});
