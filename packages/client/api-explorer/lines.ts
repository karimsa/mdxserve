import type { Difference, DifferenceAt } from "./model";

/**
 * The Example and Code views are built as items: a line, or a group (an object, an array, a
 * declaration) with opening lines, children and a closing line. Each item has a key unique
 * among its siblings (a field's name, a declaration's name) and the field it belongs to. The
 * Diff view walks the before spec's items and the spec's together by key and asks the
 * differences what changed at each field (S47): it never compares two generated texts.
 */

/** A field of a shape: where its differences are (`at`) and its trail inside that place. */
export interface FieldTarget {
	at: DifferenceAt;
	trail: readonly string[];
}

interface LineItem {
	kind: "line";
	key: string;
	/** Usually one line; a field in Rust may carry its `#[serde(rename)]` line above it. */
	lines: readonly string[];
	targets: readonly FieldTarget[];
}

interface GroupItem {
	kind: "group";
	key: string;
	open: readonly string[];
	children: readonly Item[];
	/** Null when the language closes a block by indentation (Python). */
	close: string | null;
	/** Written after every child but the last: `,` in JSON and in a Java record. */
	separator: string;
	targets: readonly FieldTarget[];
}

export type Item = LineItem | GroupItem;

export type LineMark = "same" | "added" | "removed" | "changed";

/** One line as the Diff view draws it. */
export interface DiffLine {
	mark: LineMark;
	text: string;
	/** What changed, in words, on the line that carries the difference; empty elsewhere. */
	details: readonly string[];
	breaksExistingClients: boolean;
	needsNewServer: boolean;
}

/** One side's lines: the Previous or Current view. Top-level items are set apart by a blank line. */
export function renderItems(items: readonly Item[]): string[] {
	const lines: string[] = [];
	items.forEach((item, index) => {
		if (index > 0) lines.push("");
		lines.push(...itemLines(item, ""));
	});
	return lines;
}

function itemLines(item: Item, suffix: string): string[] {
	if (item.kind === "line") return withSuffix(item.lines, suffix);
	const lines = [...item.open];
	item.children.forEach((child, index) => {
		lines.push(...itemLines(child, index < item.children.length - 1 ? item.separator : ""));
	});
	// A block closed by indentation (Python) has no separator to carry.
	if (item.close !== null) lines.push(item.close + suffix);
	return lines;
}

function withSuffix(lines: readonly string[], suffix: string): string[] {
	if (!suffix) return [...lines];
	return lines.map((line, index) => (index === lines.length - 1 ? line + suffix : line));
}

/** Pairs two sibling lists by key: the second's order, with the first's own items where they were. */
export function pairByKey<Entry extends { key: string }>(
	before: readonly Entry[],
	after: readonly Entry[],
): Array<{ before: Entry | null; after: Entry | null }> {
	const afterKeys = new Set(after.map((entry) => entry.key));
	const beforeByKey = new Map(before.map((entry) => [entry.key, entry]));
	const removedAfter = new Map<string | null, Entry[]>();
	let anchor: string | null = null;
	for (const entry of before) {
		if (afterKeys.has(entry.key)) {
			anchor = entry.key;
			continue;
		}
		removedAfter.set(anchor, [...(removedAfter.get(anchor) ?? []), entry]);
	}
	const removed = (key: string | null) =>
		(removedAfter.get(key) ?? []).map((entry) => ({ before: entry, after: null }));
	const pairs: Array<{ before: Entry | null; after: Entry | null }> = removed(null);
	for (const entry of after) {
		const previous = beforeByKey.get(entry.key) ?? null;
		pairs.push({ before: previous, after: entry });
		if (previous) pairs.push(...removed(entry.key));
	}
	return pairs;
}

function sameAt(first: DifferenceAt, second: DifferenceAt): boolean {
	if ("shape" in first) return "shape" in second && first.shape === second.shape;
	return (
		"operation" in second && first.operation === second.operation && first.part === second.part
	);
}

/** A segment that stays inside a field's own type: an array's items, an alternative. */
function isTypeSegment(segment: string): boolean {
	return segment === "[]" || segment.startsWith("|");
}

/**
 * The differences at `target`. With `absorbTypeSegments`, also those deeper in the field's own
 * type (`["tags", "[]"]` on the line of `tags`), for views that draw that type on the field's line.
 */
export function differencesAt(
	differences: readonly Difference[],
	targets: readonly FieldTarget[],
	absorbTypeSegments: boolean,
): Difference[] {
	return differences.filter((difference) =>
		targets.some((target) => {
			if (!sameAt(difference.at, target.at)) return false;
			if (difference.trail.length < target.trail.length) return false;
			if (!target.trail.every((segment, index) => difference.trail[index] === segment))
				return false;
			const rest = difference.trail.slice(target.trail.length);
			return rest.length === 0 || (absorbTypeSegments && rest.every(isTypeSegment));
		}),
	);
}

interface Note {
	details: string[];
	breaksExistingClients: boolean;
	needsNewServer: boolean;
}

const NO_NOTE: Note = { details: [], breaksExistingClients: false, needsNewServer: false };

function noteOf(differences: readonly Difference[]): Note {
	return {
		// Beside a line both types are in view, so the server's wording for that place is used.
		details: differences.flatMap((difference) => difference.inlineDetails),
		breaksExistingClients: differences.some((difference) => difference.breaksExistingClients),
		needsNewServer: differences.some((difference) => difference.needsNewServer),
	};
}

/** Marks `lines`; the note goes on the line of the field itself (the last of a line item, the first of a group). */
function marked(
	lines: readonly string[],
	mark: LineMark,
	note: Note,
	noteIndex: number,
): DiffLine[] {
	return lines.map((text, index) => ({
		mark,
		text,
		...(index === noteIndex ? note : NO_NOTE),
	}));
}

function wholeItem(item: Item, suffix: string, mark: LineMark, note: Note): DiffLine[] {
	const lines = itemLines(item, suffix);
	return marked(lines, mark, note, item.kind === "line" ? item.lines.length - 1 : 0);
}

/**
 * The lines of items only one spec has, in an operation both have: a part the spec added or
 * removed, so every line is `mark`ed. A line carries the note of its own field's difference of
 * that kind: the part's own, or each parameter's (the server compares a part's parameters with
 * none, field by field).
 */
export function oneSidedLines(
	items: readonly Item[],
	mark: "added" | "removed",
	differences: readonly Difference[],
	absorbTypeSegments: boolean,
): DiffLine[] {
	const ofKind = differences.filter((difference) => difference.kind === mark);
	const lines: DiffLine[] = [];
	items.forEach((item, index) => {
		if (index > 0) lines.push({ mark, text: "", ...NO_NOTE });
		lines.push(...oneSidedItem(item, "", mark, ofKind, absorbTypeSegments));
	});
	return lines;
}

function oneSidedItem(
	item: Item,
	suffix: string,
	mark: LineMark,
	differences: readonly Difference[],
	absorb: boolean,
): DiffLine[] {
	const note = noteOf(differencesAt(differences, item.targets, absorb));
	if (item.kind === "line")
		return marked(withSuffix(item.lines, suffix), mark, note, item.lines.length - 1);
	const lines = marked(item.open, mark, note, 0);
	item.children.forEach((child, index) => {
		const childSuffix = index < item.children.length - 1 ? item.separator : "";
		lines.push(...oneSidedItem(child, childSuffix, mark, differences, absorb));
	});
	if (item.close !== null) lines.push({ mark, text: item.close + suffix, ...NO_NOTE });
	return lines;
}

function sameText(first: readonly string[], second: readonly string[]): boolean {
	return first.length === second.length && first.every((line, index) => line === second[index]);
}

/**
 * The Diff view's lines: the spec's lines, with the before spec's own lines among them. A line
 * of a field the spec added is `added`, one it removed `removed`. A field in both with a
 * difference is one `changed` line when it reads the same in both (S46), else its old line
 * `removed` and its new one `added`; the note is on the line that is still there. Every other
 * line is the spec's, unmarked.
 *
 * So the spec's lines (the Current view) are exactly the unmarked, `added` and `changed` ones.
 */
export function diffItems(
	before: readonly Item[],
	after: readonly Item[],
	differences: readonly Difference[],
	absorbTypeSegments: boolean,
): DiffLine[] {
	const lines: DiffLine[] = [];
	let beforeSeen = false;
	let afterSeen = false;
	for (const pair of pairByKey(before, after)) {
		// The blank line between declarations belongs to the side(s) that have one before it.
		const blankBefore = Boolean(pair.before) && beforeSeen;
		const blankAfter = Boolean(pair.after) && afterSeen;
		if (blankBefore || blankAfter)
			lines.push({
				mark: blankBefore && blankAfter ? "same" : blankAfter ? "added" : "removed",
				text: "",
				...NO_NOTE,
			});
		beforeSeen ||= Boolean(pair.before);
		afterSeen ||= Boolean(pair.after);
		lines.push(...diffPair(pair.before, pair.after, "", "", differences, absorbTypeSegments));
	}
	return lines;
}

function diffPair(
	before: Item | null,
	after: Item | null,
	beforeSuffix: string,
	afterSuffix: string,
	differences: readonly Difference[],
	absorb: boolean,
): DiffLine[] {
	const here = (item: Item) => noteOf(differencesAt(differences, item.targets, absorb));
	if (!after) return before ? wholeItem(before, beforeSuffix, "removed", here(before)) : [];
	if (!before) return wholeItem(after, afterSuffix, "added", here(after));

	const found = differencesAt(differences, after.targets, absorb);
	const note = noteOf(found);
	if (after.kind === "line" || before.kind === "line") {
		const beforeLines = before.kind === "line" ? before.lines : before.open;
		const afterLines = after.kind === "line" ? after.lines : after.open;
		const comparable = after.kind === "line" && before.kind === "line";
		if (found.length === 0 && comparable) return wholeItem(after, afterSuffix, "same", NO_NOTE);
		if (comparable && sameText(beforeLines, afterLines))
			return wholeItem(after, afterSuffix, "changed", note);
		return [
			...wholeItem(before, beforeSuffix, "removed", NO_NOTE),
			...wholeItem(after, afterSuffix, "added", note),
		];
	}

	// Two groups: their opening lines, then their children walked together, then the close.
	const lines: DiffLine[] = [];
	if (found.length === 0) lines.push(...marked(after.open, "same", NO_NOTE, -1));
	else if (sameText(before.open, after.open)) lines.push(...marked(after.open, "changed", note, 0));
	else {
		lines.push(...marked(before.open, "removed", NO_NOTE, -1));
		lines.push(...marked(after.open, "added", note, 0));
	}
	const beforeChildren = before.children;
	const afterChildren = after.children;
	const beforeIndex = new Map(beforeChildren.map((child, index) => [child.key, index]));
	const afterIndex = new Map(afterChildren.map((child, index) => [child.key, index]));
	for (const pair of pairByKey(beforeChildren, afterChildren)) {
		const childBeforeSuffix =
			pair.before && beforeIndex.get(pair.before.key)! < beforeChildren.length - 1
				? before.separator
				: "";
		const childAfterSuffix =
			pair.after && afterIndex.get(pair.after.key)! < afterChildren.length - 1
				? after.separator
				: "";
		lines.push(
			...diffPair(
				pair.before,
				pair.after,
				childBeforeSuffix,
				childAfterSuffix,
				differences,
				absorb,
			),
		);
	}
	if (after.close !== null)
		lines.push({ mark: "same", text: after.close + afterSuffix, ...NO_NOTE });
	return lines;
}
