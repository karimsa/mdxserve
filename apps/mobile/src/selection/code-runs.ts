import { splitByMarks, type TextMark } from "@mdxserve/client/comments/marks";
import type { SelectionText } from "./block-runs";

/*
 * A code block's source as the runs of styled text the native selectable view draws. Unlike a
 * paragraph's (block-runs.ts), a code block's text is shown exactly as it is written, so the map
 * from the view's units to the block's one string (`node.value`) is the identity: unit `index` is
 * `{ node: 0, offset: index }`.
 */

/**
 * A stretch of a highlighted block's text in one style: the highlighting work's `CodeRun`
 * (`@mdxserve/client/document/code-runs`), by shape, so this file does not wait for it.
 */
export interface TokenRun {
	text: string;
	color: string;
	bold?: true;
	italic?: true;
	underline?: true;
}

/** What tapping a run of code does: open the threads of the highlight it is in. */
interface CodePress {
	kind: "mark";
	threadIds: readonly string[];
}

export interface SelectionCodeRun {
	/** `value.slice` of the run's range: never a token's own text. */
	text: string;
	/** A token colour name; "plain" for text no token colours. */
	color: string;
	bold: boolean;
	italic: boolean;
	underline: boolean;
	background: "none" | "mark" | "active";
	/** The threads a tap opens; null for text no highlight covers. */
	press: CodePress | null;
}

/** A token's range in the value and its style. */
interface Token {
	start: number;
	end: number;
	color: string;
	bold: boolean;
	italic: boolean;
	underline: boolean;
}

/**
 * The tokens' ranges, or one plain token over the whole value when there are none or when their
 * texts joined are not the value: selection offsets and Copy count the value's units, so tokens
 * that do not add up to it cannot be trusted with any of them.
 */
function tokensOf(value: string, tokens: readonly TokenRun[] | null): Token[] {
	const plain: Token[] = [
		{ start: 0, end: value.length, color: "plain", bold: false, italic: false, underline: false },
	];
	if (!tokens) return plain;
	const ranges: Token[] = [];
	let offset = 0;
	for (const token of tokens) {
		const end = offset + token.text.length;
		if (end > value.length || value.slice(offset, end) !== token.text) return plain;
		if (end > offset)
			ranges.push({
				start: offset,
				end,
				color: token.color,
				bold: token.bold === true,
				italic: token.italic === true,
				underline: token.underline === true,
			});
		offset = end;
	}
	return offset === value.length ? ranges : plain;
}

function sameRun(left: SelectionCodeRun, right: SelectionCodeRun): boolean {
	if (
		left.color !== right.color ||
		left.bold !== right.bold ||
		left.italic !== right.italic ||
		left.underline !== right.underline ||
		left.background !== right.background
	)
		return false;
	if (left.press === null || right.press === null) return left.press === right.press;
	return (
		left.press.threadIds.length === right.press.threadIds.length &&
		left.press.threadIds.every((id, index) => id === right.press?.threadIds[index])
	);
}

/**
 * The runs of a code block whose source is `value`, coloured by `tokens` (the highlighting
 * work's runs, or null) and cut at the edges of its comment highlights. Their texts joined are
 * `value`, unit for unit: tabs, trailing spaces, blank lines and carriage returns pass through.
 * Neighbours of the same style are one run; an empty value has none.
 */
export function selectionCodeRuns(
	value: string,
	tokens: readonly TokenRun[] | null,
	marks: readonly TextMark[],
	activeThread: string | null,
): SelectionCodeRun[] {
	const runs: SelectionCodeRun[] = [];
	if (value === "") return runs;
	const pieces = splitByMarks(value.length, marks);
	let piece = 0;
	for (const token of tokensOf(value, tokens)) {
		let start = token.start;
		while (start < token.end) {
			while (pieces[piece].end <= start) piece += 1;
			const { end: pieceEnd, threadIds } = pieces[piece];
			const end = Math.min(token.end, pieceEnd);
			const marked = threadIds.length > 0;
			const run: SelectionCodeRun = {
				text: value.slice(start, end),
				color: token.color,
				bold: token.bold,
				italic: token.italic,
				underline: token.underline,
				background: marked ? (threadIds.includes(activeThread ?? "") ? "active" : "mark") : "none",
				press: marked ? { kind: "mark", threadIds } : null,
			};
			const last = runs[runs.length - 1];
			if (last && sameRun(last, run)) last.text += run.text;
			else runs.push(run);
			start = end;
		}
	}
	return runs;
}

/** A code block's text as its view shows it: the value itself, unit `index` at offset `index`. */
export function codeSelectionText(value: string): SelectionText {
	return {
		text: value,
		pointAt: (unit) =>
			Number.isInteger(unit) && unit >= 0 && unit < value.length ? { node: 0, offset: unit } : null,
	};
}
