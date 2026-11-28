import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
	colorOfForeground,
	decodeStyle,
	FONT_BOLD,
	FONT_ITALIC,
} from "@mdxserve/shared/code-tokens";
import { HighlightingService } from "@karimsa/mdxserve/src/highlighting/service";
import { highlight } from "../src/highlight";

// The app draws code from the server's tokens (Shiki with the Oniguruma engine), the web from
// its own Shiki in the browser (the JavaScript engine). Both read one theme
// (@mdxserve/shared/code-theme); this checks they colour every fence of the example
// documents the same, character by character.

const examples = path.resolve(import.meta.dirname, "../../../example");

function fences(): { lang: string; code: string; where: string }[] {
	const found: { lang: string; code: string; where: string }[] = [];
	for (const file of fs.readdirSync(examples)) {
		if (!/\.mdx?$/.test(file)) continue;
		const text = fs.readFileSync(path.join(examples, file), "utf8");
		for (const match of text.matchAll(/^```([\w+#-]+)[^\n]*\n([\s\S]*?)^```/gm)) {
			found.push({ lang: match[1], code: match[2].replace(/\n$/, ""), where: file });
		}
	}
	return found;
}

/** One `colour/bold/italic` per character that is not whitespace, line by line. */
function webStyles(lines: { content: string; color?: string; fontStyle?: number }[][]): string[] {
	return lines.flatMap((line) =>
		line.flatMap((token) =>
			[...token.content]
				.filter((character) => !/\s/.test(character))
				.map(() => {
					const fontStyle = (token.fontStyle ?? 0) & (FONT_BOLD | FONT_ITALIC);
					return `${colorOfForeground(token.color)}/${fontStyle}`;
				}),
		),
	);
}

function serverStyles(code: string, tokens: number[][]): string[] {
	const lines = code.split(/\r?\n/);
	return tokens.flatMap((pairs, index) => {
		const styles: string[] = [];
		let offset = 0;
		for (let pair = 0; pair < pairs.length; pair += 2) {
			const style = decodeStyle(pairs[pair + 1]);
			for (const character of lines[index].slice(offset, offset + pairs[pair])) {
				if (/\s/.test(character)) continue;
				styles.push(`${style?.color}/${(style?.fontStyle ?? 0) & (FONT_BOLD | FONT_ITALIC)}`);
			}
			offset += pairs[pair];
		}
		return styles;
	});
}

describe("code highlighting on the server and in the browser", () => {
	it("colours every example fence the same", async () => {
		const service = new HighlightingService();
		const blocks = fences();
		expect(blocks.length).toBeGreaterThan(10);
		let compared = 0;
		for (const block of blocks) {
			const web = await highlight(block.lang, block.code);
			const server = await service.highlight(block.lang, block.code);
			expect(server.kind === "ok", `${block.where} ${block.lang}`).toBe(web !== null);
			if (web === null || server.kind !== "ok") continue;
			expect(serverStyles(block.code, server.tokens), `${block.where} ${block.lang}`).toEqual(
				webStyles(web),
			);
			compared++;
		}
		expect(compared).toBeGreaterThan(10);
	}, 60_000);
});
