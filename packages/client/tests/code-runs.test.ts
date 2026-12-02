import { describe, expect, it } from "vitest";
import { encodeStyle } from "@mdxserve/shared/code-tokens";
import { codeRuns, cutCodeRuns, MAX_CODE_RUNS } from "../document/code-runs";

const KEYWORD = encodeStyle("keyword", 0);
const PLAIN = encodeStyle("plain", 0);
const STRING = encodeStyle("string", 0);

describe("codeRuns", () => {
	it("turns per-line tokens into one list of runs whose texts are the value", () => {
		const node = {
			value: 'let a\r\n\n"s"',
			tokens: [[3, KEYWORD, 2, PLAIN], [], [3, encodeStyle("string", 3)]],
		};
		expect(codeRuns(node)).toEqual([
			{ text: "let", color: "keyword" },
			{ text: " a\r\n\n", color: "plain" },
			{ text: '"s"', color: "string", bold: true, italic: true },
		]);
	});

	it("gives the same array for the same node", () => {
		const node = { value: "let", tokens: [[3, KEYWORD]] };
		expect(codeRuns(node)).toBe(codeRuns(node));
	});

	it("is null when there are no tokens or they do not fit the value", () => {
		expect(codeRuns({ value: "let" })).toBeNull();
		expect(codeRuns({ value: "let", tokens: [[2, KEYWORD]] })).toBeNull();
		expect(codeRuns({ value: "let", tokens: [[4, KEYWORD]] })).toBeNull();
		expect(codeRuns({ value: "let\nx", tokens: [[3, KEYWORD]] })).toBeNull();
		expect(codeRuns({ value: "let", tokens: [[3]] })).toBeNull();
		expect(codeRuns({ value: "let", tokens: [[3, 9]] })).toBeNull();
		expect(codeRuns({ value: "let", tokens: [[3, KEYWORD | (8 << 4)]] })).toBeNull();
		expect(codeRuns({ value: "let", tokens: [[0, KEYWORD, 3, KEYWORD]] })).toBeNull();
	});

	it("is null for a block with more runs than it draws in colour", () => {
		const count = MAX_CODE_RUNS + 1;
		const value = "ab".repeat(count);
		const line: number[] = [];
		for (let index = 0; index < count; index++) line.push(1, KEYWORD, 1, STRING);
		expect(codeRuns({ value, tokens: [line] })).toBeNull();
	});
});

describe("cutCodeRuns", () => {
	it("cuts runs at highlight edges and keeps each piece's run", () => {
		const runs = codeRuns({ value: 'let s = "x"', tokens: [[3, KEYWORD, 5, PLAIN, 3, STRING]] });
		if (!runs) throw new Error("expected runs");
		const pieces = cutCodeRuns(runs, [{ start: 1, end: 9, threadId: "one" }]);
		expect(pieces.map(({ text, run, threadIds }) => [text, run.color, threadIds])).toEqual([
			["l", "keyword", []],
			["et", "keyword", ["one"]],
			[" s = ", "plain", ["one"]],
			['"', "string", ["one"]],
			['x"', "string", []],
		]);
		expect(pieces.map(({ start, end }) => [start, end])).toEqual([
			[0, 1],
			[1, 3],
			[3, 8],
			[8, 9],
			[9, 11],
		]);
	});
});
