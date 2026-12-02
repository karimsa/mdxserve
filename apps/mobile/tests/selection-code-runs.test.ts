import { describe, expect, it } from "@jest/globals";
import type { Highlight } from "@mdxserve/client/comments/highlights";
import { runActions } from "../src/selection/block-runs";
import type { CodeRun } from "@mdxserve/client/document/code-runs";
import { codeSelectionText, selectionCodeRuns } from "../src/selection/code-runs";
import { nativeCodeRuns, type CodeTheme } from "../src/selection/native-runs";

const VALUE = 'const greeting = "hi";\n\treturn greeting;  \n';

const TOKENS: CodeRun[] = [
	{ text: "const", color: "keyword", bold: true },
	{ text: " greeting = ", color: "plain" },
	{ text: '"hi"', color: "string", italic: true },
	{ text: ";\n\t", color: "punct" },
	{ text: "return", color: "keyword", underline: true },
	{ text: " greeting;  \n", color: "plain" },
];

const highlight = (start: number, end: number, threadId: string): Highlight => ({
	start,
	end,
	threadId,
});

const texts = (runs: { text: string }[]) => runs.map((run) => run.text);

describe("selectionCodeRuns", () => {
	it("is one plain run of the value when there are no tokens and no highlights", () => {
		expect(selectionCodeRuns(VALUE, null, [], null)).toEqual([
			{
				text: VALUE,
				color: "plain",
				bold: false,
				italic: false,
				underline: false,
				background: "none",
				press: null,
			},
		]);
	});

	it("keeps each token's colour and style", () => {
		const runs = selectionCodeRuns(VALUE, TOKENS, [], null);
		expect(texts(runs)).toEqual(texts(TOKENS));
		expect(runs[0]).toMatchObject({ color: "keyword", bold: true, italic: false });
		expect(runs[2]).toMatchObject({ color: "string", italic: true, bold: false });
		expect(runs[4]).toMatchObject({ color: "keyword", underline: true, bold: false });
	});

	it("cuts a token at a highlight's edges; both halves keep the token's style", () => {
		// "greeting" in the second token, and half of the string token.
		const start = VALUE.indexOf("greeting");
		const runs = selectionCodeRuns(
			VALUE,
			TOKENS,
			[
				highlight(start, start + 8, "one"),
				highlight(VALUE.indexOf('"hi"') + 2, VALUE.indexOf(";"), "two"),
			],
			"two",
		);
		expect(texts(runs)).toEqual([
			"const",
			" ",
			"greeting",
			" = ",
			'"h',
			'i"',
			";\n\t",
			"return",
			" greeting;  \n",
		]);
		expect(runs[2]).toMatchObject({
			color: "plain",
			background: "highlight",
			press: { kind: "highlight", threadIds: ["one"] },
		});
		expect(runs[4]).toMatchObject({
			color: "string",
			italic: true,
			background: "none",
			press: null,
		});
		expect(runs[5]).toMatchObject({
			color: "string",
			italic: true,
			background: "active",
			press: { kind: "highlight", threadIds: ["two"] },
		});
	});

	it("ignores tokens whose texts do not join to the value", () => {
		const shifted: CodeRun[] = [...TOKENS.slice(0, -1), { text: " greeting;\n", color: "plain" }];
		expect(selectionCodeRuns(VALUE, shifted, [], null)).toEqual(
			selectionCodeRuns(VALUE, null, [], null),
		);
		const short = TOKENS.slice(0, 2);
		expect(texts(selectionCodeRuns(VALUE, short, [], null))).toEqual([VALUE]);
		const extra: CodeRun[] = [...TOKENS, { text: "x", color: "plain" }];
		expect(texts(selectionCodeRuns(VALUE, extra, [], null))).toEqual([VALUE]);
	});

	it("merges neighbours of the same style and drops empty tokens", () => {
		const runs = selectionCodeRuns(
			"ab cd",
			[
				{ text: "ab", color: "plain" },
				{ text: "", color: "keyword" },
				{ text: " cd", color: "plain" },
			],
			[],
			null,
		);
		expect(texts(runs)).toEqual(["ab cd"]);
	});

	it("gives no runs for an empty value", () => {
		expect(selectionCodeRuns("", null, [highlight(0, 3, "one")], null)).toEqual([]);
	});

	it("passes carriage returns, tabs and blank lines through", () => {
		const value = "a\r\n\r\n\tb  \n\n";
		expect(texts(selectionCodeRuns(value, null, [highlight(1, 4, "one")], null)).join("")).toBe(
			value,
		);
	});

	it("offers a highlight in code to VoiceOver", () => {
		const runs = selectionCodeRuns(VALUE, null, [highlight(6, 14, "one")], null);
		expect(runActions({ runs })).toEqual([{ name: "Show comment on: greeting", index: 1 }]);
	});
});

describe("codeSelectionText", () => {
	it("maps every unit to the same offset of the value, and nothing outside it", () => {
		const text = codeSelectionText("a\tb");
		expect(text.text).toBe("a\tb");
		expect([0, 1, 2].map((unit) => text.pointAt(unit))).toEqual([
			{ node: 0, offset: 0 },
			{ node: 0, offset: 1 },
			{ node: 0, offset: 2 },
		]);
		expect(text.pointAt(3)).toBeNull();
		expect(text.pointAt(-1)).toBeNull();
	});
});

describe("nativeCodeRuns", () => {
	const theme: CodeTheme = {
		fontFamily: "JetBrains Mono",
		fontWeight: 400,
		boldWeight: 500,
		fontSize: 12,
		lineHeight: 20,
		color: 1,
		palette: { keyword: 2, string: 3 },
		highlight: 10,
		highlightActive: 11,
	};

	it("draws each run in the code face, its token's colour and the highlight's background", () => {
		const runs = nativeCodeRuns(
			selectionCodeRuns(VALUE, TOKENS, [highlight(0, 5, "one")], "one"),
			theme,
		);
		expect(runs[0]).toEqual({
			text: "const",
			fontFamily: "JetBrains Mono",
			fontWeight: 500,
			fontSize: 12,
			italic: false,
			color: 2,
			backgroundColor: 11,
			rounded: false,
			strikethrough: false,
			underline: false,
			pressable: true,
			letterSpacing: 0,
			source: 0,
		});
		expect(runs[1]).toMatchObject({ color: 1, fontWeight: 400, backgroundColor: null });
		expect(runs[2]).toMatchObject({ color: 3, italic: true });
		// A colour the theme has not draws in the block's own colour.
		expect(runs[3]).toMatchObject({ color: 1 });
		expect(runs[4]).toMatchObject({ underline: true, source: 4 });
	});
});
