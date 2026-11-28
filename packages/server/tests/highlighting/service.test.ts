import path from "node:path";
import { describe, expect, it } from "vitest";
import { decodeStyle } from "@mdxserve/shared/code-tokens";
import { DocumentService } from "../../src/document/service.js";
import type { BlockNode, DocumentTree } from "../../src/document/schema.js";
import { DEFAULT_LIMITS, HighlightingService } from "../../src/highlighting/service.js";
import { builtinRegistry } from "../helpers/components.js";

const parser = new DocumentService(
	builtinRegistry,
	(relative, docPath) => `${path.posix.dirname(docPath)}/${relative}`,
);

/** Each run of a result as `[text, colour]`, so a test reads like the code it highlights. */
function colored(code: string, tokens: number[][]): [string, string][][] {
	const lines = code.split(/\r?\n/);
	return tokens.map((pairs, index) => {
		const runs: [string, string][] = [];
		let offset = 0;
		for (let pair = 0; pair < pairs.length; pair += 2) {
			const text = lines[index].slice(offset, offset + pairs[pair]);
			runs.push([text, decodeStyle(pairs[pair + 1])?.color ?? "?"]);
			offset += pairs[pair];
		}
		return runs;
	});
}

async function tokensOf(service: HighlightingService, lang: string | null, code: string) {
	const result = await service.highlight(lang, code);
	if (result.kind !== "ok") throw new Error(`expected tokens, got ${result.kind}`);
	return result.tokens;
}

function codeNodes(tree: DocumentTree): Extract<BlockNode, { type: "code" }>[] {
	const found: Extract<BlockNode, { type: "code" }>[] = [];
	const visit = (value: unknown): void => {
		if (Array.isArray(value)) return value.forEach(visit);
		if (typeof value !== "object" || value === null) return;
		const node = value as { type?: string; children?: unknown; items?: unknown; tabs?: unknown };
		if (node.type === "code") found.push(node as Extract<BlockNode, { type: "code" }>);
		visit(node.children);
		visit(node.items);
		visit(node.tabs);
	};
	visit(tree.children);
	return found;
}

describe("HighlightingService.highlight", () => {
	const service = new HighlightingService();

	it("colours a TypeScript block by the code theme's tokens", async () => {
		const code = 'const name = "mdx"; // greet\nfunction greet() {}';
		expect(colored(code, await tokensOf(service, "ts", code))).toEqual([
			[
				["const", "keyword"],
				[" name ", "plain"],
				["= ", "keyword"],
				['"mdx"', "string"],
				["; ", "punct"],
				["// greet", "comment"],
			],
			[
				["function ", "keyword"],
				["greet", "function"],
				["() {}", "punct"],
			],
		]);
	});

	it("resolves languages as the web client does", async () => {
		for (const lang of ["typescript", "ts", "TS", "bash", "Bash", "c++", "C++", "mermaid", "mdx"]) {
			expect((await service.highlight(lang, "x")).kind, lang).toBe("ok");
		}
		// An id is matched as written; only aliases are matched in lower case.
		for (const lang of ["TypeScript", "text", "TXT", "plaintext", "nope", "constructor"]) {
			expect((await service.highlight(lang, "x")).kind, lang).toBe("unsupported");
		}
		expect((await service.highlight(null, "x")).kind).toBe("unsupported");
	});

	it("splits lines at \\n and \\r\\n, and gives an empty line no runs", async () => {
		const tokens = await tokensOf(service, "ts", "let a\r\n\nlet b");
		expect(tokens).toHaveLength(3);
		expect(tokens[1]).toEqual([]);
		expect(colored("let a\r\n\nlet b", tokens)[2]).toEqual([
			["let", "keyword"],
			[" b", "plain"],
		]);
	});

	it("covers the \\r a line ends with by a plain run, so it never joins the line break", async () => {
		const code = "let a\r\r\nlet b";
		const tokens = await tokensOf(service, "ts", code);
		expect(colored(code, tokens)[0]).toEqual([
			["let", "keyword"],
			[" a\r", "plain"],
		]);
	});

	it("leaves a block over the line or byte limit plain", async () => {
		expect((await service.highlight("ts", "x\n".repeat(DEFAULT_LIMITS.blockLines))).kind).toBe(
			"too-large",
		);
		expect((await service.highlight("ts", "x".repeat(DEFAULT_LIMITS.blockBytes + 1))).kind).toBe(
			"too-large",
		);
		// Bytes, not characters: 22,000 three-byte characters are over 64 KB.
		expect((await service.highlight("ts", "€".repeat(22_000))).kind).toBe("too-large");
	});

	it("leaves an overlong line as one plain run and highlights the rest", async () => {
		const small = new HighlightingService({ ...DEFAULT_LIMITS, lineLength: 20 });
		const code = `const a = "${"x".repeat(30)}";\nconst b = 1;`;
		const tokens = await tokensOf(small, "ts", code);
		expect(tokens[0]).toEqual([code.split("\n")[0].length, 0]);
		expect(colored(code, tokens)[1][0]).toEqual(["const", "keyword"]);
	});

	it("gives the same tokens whatever the chunk size, carrying the grammar state across chunks", async () => {
		// A block comment that spans chunks must stay a comment on every line.
		const code = [
			"/*",
			...Array.from({ length: 9 }, (_, line) => `line ${line}`),
			"*/",
			"let x",
		].join("\n");
		const whole = await tokensOf(new HighlightingService(), "ts", code);
		const chunked = await tokensOf(
			new HighlightingService({ ...DEFAULT_LIMITS, chunkLines: 2 }),
			"ts",
			code,
		);
		expect(chunked).toEqual(whole);
		expect(colored(code, chunked)[5]).toEqual([["line 4", "comment"]]);
	});

	it("leaves a block plain, and uncached, when a chunk may have hit Shiki's per-line time limit", async () => {
		// Any chunk takes at least 0 ms, so every block counts as slow.
		const slow = new HighlightingService({ ...DEFAULT_LIMITS, lineMs: 0 });
		expect((await slow.highlight("ts", "const a = 1;")).kind).toBe("timed-out");
		expect((await slow.highlight("ts", "const a = 1;")).kind).toBe("timed-out");
	});

	it("answers a repeated block from its cache", async () => {
		const fresh = new HighlightingService();
		const code = "const cached = true;";
		const first = await tokensOf(fresh, "ts", code);
		expect(await tokensOf(fresh, "ts", code)).toBe(first);
	});

	it("drops the least recently used tokens past the cache's size", async () => {
		const tiny = new HighlightingService({ ...DEFAULT_LIMITS, cacheChars: 10 });
		const first = await tokensOf(tiny, "ts", "let a = 1;");
		await tokensOf(tiny, "ts", "let b = 2;");
		expect(await tokensOf(tiny, "ts", "let a = 1;")).not.toBe(first);
	});
});

describe("HighlightingService.highlightTree", () => {
	it("fills tokens on every code block wherever it is nested, mermaid included", async () => {
		const { tree } = parser.parse(
			[
				"# Doc",
				"",
				"```ts",
				"const top = 1;",
				"```",
				"",
				"- item",
				"",
				"  ```bash",
				"  echo nested",
				"  ```",
				"",
				"> ```json",
				'> {"quoted": true}',
				"> ```",
				"",
				"```mermaid",
				"graph TD; A-->B",
				"```",
				"",
				"```",
				"no language",
				"```",
			].join("\n"),
			"/docs/doc.md",
		);
		await new HighlightingService().highlightTree(tree);
		const blocks = codeNodes(tree);
		expect(blocks.map((block) => [block.lang, block.tokens !== undefined])).toEqual([
			["ts", true],
			["bash", true],
			["json", true],
			["mermaid", true],
			[null, false],
		]);
	});

	it("stops at the document's line budget and leaves the later blocks plain", async () => {
		const fence = (name: string) => ["```ts", `const ${name} = 1;`, "let more;", "```", ""];
		const { tree } = parser.parse(
			["# Doc", "", ...fence("a"), ...fence("b"), ...fence("c")].join("\n"),
			"/docs/doc.md",
		);
		const service = new HighlightingService({ ...DEFAULT_LIMITS, documentLines: 5 });
		await service.highlightTree(tree);
		expect(codeNodes(tree).map((block) => block.tokens !== undefined)).toEqual([true, true, false]);
	});

	it("stops at the document's time budget", async () => {
		const { tree } = parser.parse("```ts\nconst a = 1;\n```\n", "/docs/doc.md");
		await new HighlightingService({ ...DEFAULT_LIMITS, documentMs: 0 }).highlightTree(tree);
		expect(codeNodes(tree)[0].tokens).toBeUndefined();
	});

	it("gives the event loop a turn between short blocks too", async () => {
		const service = new HighlightingService();
		// Load Shiki and the grammar first, so only tokenising is left.
		await tokensOf(service, "ts", "let warm = 0;");
		const fences = Array.from(
			{ length: 20 },
			(_, index) => `\`\`\`ts\nconst short${index} = ${index};\n\`\`\`\n`,
		);
		const { tree } = parser.parse(fences.join("\n"), "/docs/doc.md");
		let turned = false;
		setImmediate(() => {
			turned = true;
		});
		await service.highlightTree(tree);
		expect(turned).toBe(true);
		expect(codeNodes(tree).every((block) => block.tokens !== undefined)).toBe(true);
	});

	it("gives the event loop a turn between chunks of a large block", async () => {
		const service = new HighlightingService({ ...DEFAULT_LIMITS, chunkLines: 10 });
		const code = Array.from({ length: 100 }, (_, line) => `const line${line} = ${line};`).join(
			"\n",
		);
		let turns = 0;
		const ticker = setInterval(() => turns++, 0);
		try {
			await tokensOf(service, "ts", code);
		} finally {
			clearInterval(ticker);
		}
		expect(turns).toBeGreaterThan(0);
	});
});
