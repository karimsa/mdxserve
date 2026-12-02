import type { Highlight } from "@mdxserve/client/comments/highlights";
import { cutCodeRuns, type CodeColor, type CodeRun } from "@mdxserve/client/document/code-runs";
import type { SelectionText } from "./block-runs";

/*
 * A code block's source as the runs of styled text the native selectable view draws. Unlike a
 * paragraph's (block-runs.ts), a code block's text is shown exactly as it is written, so the map
 * from the view's units to the block's one string (`node.value`) is the identity: unit `index` is
 * `{ node: 0, offset: index }`. The runs are cut at the comment highlights by `cutCodeRuns`, the
 * cutter `MarkedText` uses for the `Text` drawing, so both drawings cut in the same places.
 */

/** What tapping a run of code does: open the threads of the highlight it is in. */
interface CodePress {
	kind: "highlight";
	threadIds: readonly string[];
}

export interface SelectionCodeRun {
	/** `value.slice` of the run's range: never a token's own text. */
	text: string;
	/** Its token's colour; "plain" for a block without tokens. */
	color: CodeColor;
	bold: boolean;
	italic: boolean;
	underline: boolean;
	background: "none" | "highlight" | "active";
	/** The threads a tap opens; null for text no highlight covers. */
	press: CodePress | null;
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
 * The runs of a code block whose source is `value`, coloured by `tokens` (`codeRuns(node)`, or
 * null) and cut at the edges of its comment highlights. Their texts joined are `value`, unit for
 * unit: tabs, trailing spaces, blank lines and carriage returns pass through. Tokens whose texts
 * do not join to the value are not trusted (selection offsets and Copy count the value's units)
 * and the block is plain. Neighbours of the same style are one run; an empty value has none.
 */
export function selectionCodeRuns(
	value: string,
	tokens: readonly CodeRun[] | null,
	highlights: readonly Highlight[],
	activeThread: string | null,
): SelectionCodeRun[] {
	const runs: SelectionCodeRun[] = [];
	if (value === "") return runs;
	const trusted = tokens !== null && tokens.map((token) => token.text).join("") === value;
	const source: readonly CodeRun[] = trusted ? tokens : [{ text: value, color: "plain" }];
	for (const piece of cutCodeRuns(source, highlights)) {
		if (piece.end <= piece.start) continue;
		const highlighted = piece.threadIds.length > 0;
		const run: SelectionCodeRun = {
			text: value.slice(piece.start, piece.end),
			color: piece.run.color,
			bold: piece.run.bold === true,
			italic: piece.run.italic === true,
			underline: piece.run.underline === true,
			background: highlighted
				? piece.threadIds.includes(activeThread ?? "")
					? "active"
					: "highlight"
				: "none",
			press: highlighted ? { kind: "highlight", threadIds: piece.threadIds } : null,
		};
		const last = runs[runs.length - 1];
		if (last && sameRun(last, run)) last.text += run.text;
		else runs.push(run);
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
