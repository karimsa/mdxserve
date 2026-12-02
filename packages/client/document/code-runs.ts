import {
	decodeStyle,
	FONT_BOLD,
	FONT_ITALIC,
	FONT_UNDERLINE,
	type CodeColor,
} from "@mdxserve/shared/code-tokens";
import { splitByHighlights, type Highlight } from "../comments/highlights";

export type { CodeColor };

/** A stretch of a code block's text in one style. */
export interface CodeRun {
	text: string;
	color: CodeColor;
	bold?: true;
	italic?: true;
	underline?: true;
}

/**
 * The most runs one block is drawn with in colour. A block with more (minified code, a long
 * generated file) is drawn plain: each coloured run is a nested `Text` to lay out.
 *
 * @internal Exported for its tests.
 */
export const MAX_CODE_RUNS = 5000;

/** A line and the line break after it ("" for the last line), as the server splits a block. */
function linesOf(value: string): { text: string; end: string }[] {
	const lines: { text: string; end: string }[] = [];
	const breaks = /\r?\n/g;
	let start = 0;
	for (const match of value.matchAll(breaks)) {
		lines.push({ text: value.slice(start, match.index), end: match[0] });
		start = match.index + match[0].length;
	}
	lines.push({ text: value.slice(start), end: "" });
	return lines;
}

function sameStyle(left: CodeRun, right: CodeRun): boolean {
	return (
		left.color === right.color &&
		left.bold === right.bold &&
		left.italic === right.italic &&
		left.underline === right.underline
	);
}

function push(runs: CodeRun[], run: CodeRun): void {
	if (run.text === "") return;
	const last = runs.at(-1);
	if (last && sameStyle(last, run)) last.text += run.text;
	else runs.push(run);
}

/**
 * Each node's runs, so every caller drawing one node gets the same array for as long as the
 * node lives. A node is never changed after it arrives: a refetch that changes a block brings a
 * new node.
 */
const decoded = new WeakMap<object, readonly CodeRun[] | null>();

/**
 * A highlighted code node's runs, in order: their texts joined are exactly `node.value`, so an
 * offset into them is an offset into the value (the one comment anchors use). Line breaks sit
 * in `plain` runs. Null when the node has no tokens, or tokens that do not fit its value (a
 * different line count, lengths that do not add up, a style no server sends), or more than
 * `MAX_CODE_RUNS` runs: the block is then drawn plain.
 */
export function codeRuns(node: { value: string; tokens?: number[][] }): readonly CodeRun[] | null {
	const known = decoded.get(node);
	if (known !== undefined) return known;
	const runs = decode(node);
	decoded.set(node, runs);
	return runs;
}

function decode(node: { value: string; tokens?: number[][] }): CodeRun[] | null {
	const { tokens } = node;
	if (!tokens) return null;
	const lines = linesOf(node.value);
	if (lines.length !== tokens.length) return null;
	const runs: CodeRun[] = [];
	for (const [index, line] of lines.entries()) {
		const pairs = tokens[index];
		if (pairs.length % 2 !== 0) return null;
		let offset = 0;
		for (let pair = 0; pair < pairs.length; pair += 2) {
			const length = pairs[pair];
			const style = decodeStyle(pairs[pair + 1]);
			if (!Number.isInteger(length) || length <= 0 || style === null) return null;
			if (offset + length > line.text.length) return null;
			const run: CodeRun = { text: line.text.slice(offset, offset + length), color: style.color };
			if (style.fontStyle & FONT_BOLD) run.bold = true;
			if (style.fontStyle & FONT_ITALIC) run.italic = true;
			if (style.fontStyle & FONT_UNDERLINE) run.underline = true;
			push(runs, run);
			offset += length;
		}
		if (offset !== line.text.length) return null;
		push(runs, { text: line.end, color: "plain" });
		if (runs.length > MAX_CODE_RUNS) return null;
	}
	return runs;
}

/** A stretch of one run under one set of comment highlights; `start` and `end` are offsets into the value. */
export interface CodePiece {
	start: number;
	end: number;
	text: string;
	run: CodeRun;
	/** The threads whose highlights cover all of the piece; none for unhighlighted code. */
	threadIds: readonly string[];
}

/**
 * Cuts a block's runs at every comment highlight edge (highlights in the value's offsets, as
 * `splitByHighlights` takes them). The pieces are in order and their texts joined are the runs'.
 */
export function cutCodeRuns(
	runs: readonly CodeRun[],
	highlights: readonly Highlight[],
): CodePiece[] {
	const length = runs.reduce((sum, run) => sum + run.text.length, 0);
	const highlightPieces = splitByHighlights(length, highlights);
	const pieces: CodePiece[] = [];
	let runStart = 0;
	let highlightIndex = 0;
	for (const run of runs) {
		const runEnd = runStart + run.text.length;
		let start = runStart;
		while (start < runEnd) {
			while (highlightPieces[highlightIndex].end <= start) highlightIndex++;
			const end = Math.min(runEnd, highlightPieces[highlightIndex].end);
			pieces.push({
				start,
				end,
				text: run.text.slice(start - runStart, end - runStart),
				run,
				threadIds: highlightPieces[highlightIndex].threadIds,
			});
			start = end;
		}
		runStart = runEnd;
	}
	return pieces;
}
