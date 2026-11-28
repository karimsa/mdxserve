import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { decodeStyle } from "@mdxserve/shared/code-tokens";
import { encodeLine } from "../../src/highlighting/encode.js";
import { DEFAULT_LIMITS, HighlightingService } from "../../src/highlighting/service.js";

const service = new HighlightingService();

/** Code made of fragments the grammars care about, so runs of every colour appear. */
const fragment = fc.constantFrom(
	"const ",
	"let x",
	" = ",
	'"str"',
	"'s'",
	"`t ${a}`",
	"42",
	"// note",
	"/* open",
	"*/",
	"# hash",
	"fn()",
	'<div a="b">',
	"{",
	"}",
	"\t",
	"  ",
	"€",
	"😀",
	"\\",
	"\n",
	"\r\n",
	"\r",
);
const code = fc.array(fragment, { maxLength: 40 }).map((parts) => parts.join(""));
const lang = fc.constantFrom(
	"ts",
	"python",
	"bash",
	"json",
	"html",
	"css",
	"md",
	"mermaid",
	"yaml",
);

describe("HighlightingService guarantees", () => {
	it("gives one line of runs per line, whose lengths add up to the line, in styles a client can read", async () => {
		await fc.assert(
			fc.asyncProperty(lang, code, async (language, source) => {
				const result = await service.highlight(language, source);
				expect(result.kind).toBe("ok");
				if (result.kind !== "ok") return;
				const lines = source.split(/\r?\n/);
				expect(result.tokens).toHaveLength(lines.length);
				result.tokens.forEach((pairs, index) => {
					expect(pairs.length % 2).toBe(0);
					let total = 0;
					for (let pair = 0; pair < pairs.length; pair += 2) {
						expect(pairs[pair]).toBeGreaterThan(0);
						expect(decodeStyle(pairs[pair + 1])).not.toBeNull();
						// Merged: two neighbours never share a style.
						if (pair > 0) expect(pairs[pair + 1]).not.toBe(pairs[pair - 1]);
						total += pairs[pair];
					}
					expect(total).toBe(lines[index].length);
				});
			}),
			{ numRuns: 150 },
		);
	});

	it("keeps a line that ends in \\r apart from the next line, in chunks of any size", async () => {
		const source = "const \r\r\nlet b";
		const whole = await service.highlight("ts", source);
		const chunked = await new HighlightingService({ ...DEFAULT_LIMITS, chunkLines: 1 }).highlight(
			"ts",
			source,
		);
		expect(chunked).toEqual(whole);
	});

	it("gives the same tokens however the block is cut into chunks", async () => {
		await fc.assert(
			fc.asyncProperty(
				lang,
				code,
				fc.integer({ min: 1, max: 5 }),
				async (language, source, chunkLines) => {
					const chunked = new HighlightingService({ ...DEFAULT_LIMITS, chunkLines });
					expect(await chunked.highlight(language, source)).toEqual(
						await service.highlight(language, source),
					);
				},
			),
			{ numRuns: 60 },
		);
	});

	it("never sends a colour, only numbers", async () => {
		await fc.assert(
			fc.asyncProperty(lang, code, async (language, source) => {
				const result = await service.highlight(language, source);
				if (result.kind === "ok") expect(JSON.stringify(result.tokens)).toMatch(/^[[\]\d,]*$/);
			}),
			{ numRuns: 50 },
		);
	});
});

describe("encodeLine", () => {
	const piece = fc.record({
		content: fc.constantFrom("a", "bc", " ", "  ", "\t", "x y", ""),
		color: fc.option(
			fc.constantFrom("var(--syntax-keyword)", "var(--syntax-string)", "var(--code-fg)", "#fff"),
			{ nil: undefined },
		),
		fontStyle: fc.option(fc.constantFrom(0, 1, 2, 4, 3), { nil: undefined }),
	});

	it("keeps the line's length and never leaves two neighbours of one style", () => {
		fc.assert(
			fc.property(fc.array(piece, { maxLength: 12 }), (pieces) => {
				const encoded = encodeLine(pieces);
				const lengths = encoded.filter((_, index) => index % 2 === 0);
				const styles = encoded.filter((_, index) => index % 2 === 1);
				expect(lengths.reduce((sum, length) => sum + length, 0)).toBe(
					pieces.reduce((sum, { content }) => sum + content.length, 0),
				);
				styles.forEach((style, index) => {
					if (index > 0) expect(style).not.toBe(styles[index - 1]);
				});
			}),
		);
	});
});
