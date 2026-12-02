import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { CODE_COLORS, encodeStyle } from "@mdxserve/shared/code-tokens";
import { codeRuns, cutCodeRuns } from "../document/code-runs";

/** A block as runs of text in styles, and the per-line tokens a server sends for it. A lone `\r` is text, so it is never followed by a fragment's `\n`. */
const block = fc
	.array(
		fc.record({
			text: fc.constantFrom("a", "bc", " ", "€", "😀", "\n", "\r\n", "\rz", "x\ny"),
			color: fc.constantFrom(...CODE_COLORS),
			fontStyle: fc.constantFrom(0, 1, 2, 4, 7),
		}),
		{ maxLength: 20 },
	)
	.map((pieces) => {
		const value = pieces.map(({ text }) => text).join("");
		const tokens: number[][] = [[]];
		for (const { text, color, fontStyle } of pieces) {
			text.split(/(\r?\n)/).forEach((part, index) => {
				if (index % 2 === 1) tokens.push([]);
				else if (part.length > 0)
					tokens[tokens.length - 1].push(part.length, encodeStyle(color, fontStyle));
			});
		}
		return { value, tokens };
	});

const highlights = fc.array(
	fc.record({
		start: fc.integer({ min: -2, max: 30 }),
		end: fc.integer({ min: -2, max: 30 }),
		threadId: fc.constantFrom("one", "two"),
	}),
	{ maxLength: 4 },
);

describe("codeRuns guarantees", () => {
	it("gives runs whose texts joined are exactly the value, with no two neighbours alike", () => {
		fc.assert(
			fc.property(block, (node) => {
				const runs = codeRuns(node);
				expect(runs).not.toBeNull();
				expect(runs?.map(({ text }) => text).join("")).toBe(node.value);
				runs?.forEach((run, index) => {
					expect(run.text.length).toBeGreaterThan(0);
					const previous = runs[index - 1];
					if (previous) expect({ ...previous, text: "" }).not.toEqual({ ...run, text: "" });
				});
			}),
		);
	});

	it("never accepts tokens that do not add up to the value", () => {
		fc.assert(
			fc.property(block, fc.integer({ min: 1, max: 3 }), (node, extra) => {
				const line = node.tokens.findIndex((pairs) => pairs.length > 0);
				if (line < 0) return;
				const tokens = node.tokens.map((pairs) => [...pairs]);
				tokens[line][0] += extra;
				expect(codeRuns({ value: node.value, tokens })).toBeNull();
			}),
		);
	});

	it("cuts at highlight edges without losing or reordering text", () => {
		fc.assert(
			fc.property(block, highlights, (node, highlightList) => {
				const runs = codeRuns(node) ?? [];
				const pieces = cutCodeRuns(runs, highlightList);
				expect(pieces.map(({ text }) => text).join("")).toBe(node.value);
				for (const piece of pieces) {
					expect(node.value.slice(piece.start, piece.end)).toBe(piece.text);
					for (const highlight of highlightList) {
						const covers =
							highlight.start <= piece.start &&
							highlight.end >= piece.end &&
							highlight.end > highlight.start;
						expect(piece.threadIds.includes(highlight.threadId) || !covers).toBe(true);
					}
				}
			}),
		);
	});
});
