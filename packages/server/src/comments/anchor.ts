import type { Root, RootContent } from "mdast";
import { toString as mdastToString } from "mdast-util-to-string";
import {
	resolveCell,
	tableModelsOf,
	type AnchorTree,
	type TableModel,
} from "@mdxserve/shared/cell-anchor";
import type { Diagnostic } from "../validation/validate.js";
import { MAX_ANCHOR_HEADING, type CommentThread } from "./schema.js";

/** Collapse runs of whitespace to one space, then trim. Must match `apps/web/src/comments/anchor.ts`. */
export function normalizeText(text: string): string {
	return text.replace(/\s+/g, " ").trim();
}

/**
 * The comparison key of a heading: its normalized text cut to the stored
 * heading limit. Must match `headingKey` in `apps/web/src/comments/anchor.ts`, which
 * is what the browser stores, so a heading longer than the limit still matches.
 * @internal Exported for its tests.
 */
export function headingKey(text: string): string {
	return normalizeText(text).slice(0, MAX_ANCHOR_HEADING).trimEnd();
}

type AnchorState = "exact" | "block" | "section" | "detached";

interface StaticBlock {
	text: string;
	/** Index into `headings` of the block's section, or -1 before the first heading. */
	section: number;
}

interface Collected {
	blocks: StaticBlock[];
	headings: string[];
}

/**
 * Blocks in document order, with the section each belongs to.
 * @internal Exported for its tests.
 */
export function collectBlocks(tree: Root): Collected {
	const blocks: StaticBlock[] = [];
	const headings: string[] = [];
	let section = -1;

	function visit(node: RootContent | Root) {
		switch (node.type) {
			case "heading": {
				headings.push(normalizeText(mdastToString(node)));
				section = headings.length - 1;
				blocks.push({ text: headings[section], section });
				return;
			}
			case "paragraph":
			case "tableCell":
				blocks.push({ text: normalizeText(mdastToString(node)), section });
				return;
			case "code":
				blocks.push({ text: normalizeText(node.value), section });
				return;
			default:
				break;
		}
		if ("children" in node && Array.isArray(node.children)) {
			for (const child of node.children as RootContent[]) visit(child);
		}
	}

	visit(tree);
	return { blocks, headings };
}

/**
 * Static approximation of the browser's anchor resolution, over the mdast tree.
 * @internal Exported for its tests.
 */
export function resolveAnchorStatically(
	collected: Collected,
	anchor: CommentThread["anchor"],
): AnchorState {
	const { blocks, headings } = collected;
	let matching: Set<number>;
	if (anchor.heading === null) matching = new Set([-1]);
	else {
		matching = new Set<number>();
		const wanted = headingKey(anchor.heading);
		headings.forEach((text, index) => {
			if (headingKey(text) === wanted) matching.add(index);
		});
		if (matching.size === 0) return "detached";
	}
	const wantedBlock = normalizeText(anchor.block);
	const block = blocks.find(
		(candidate) => matching.has(candidate.section) && candidate.text.endsWith(wantedBlock),
	);
	if (!block) return "section";
	return block.text.includes(normalizeText(anchor.quote)) ? "exact" : "block";
}

/** The warning for an open thread on a table cell, or undefined when its cell is found. */
function cellAnchorMessage(
	thread: CommentThread,
	tables: readonly TableModel[],
): string | undefined {
	const { cell, quote } = thread.anchor;
	if (!cell) return undefined;
	const match = resolveCell(cell, quote, tables);
	// A changed value is not a problem: the reader sees the cell with a note.
	if (match.kind === "cell") return undefined;
	if (match.kind === "none")
		return `Comment thread "${thread.id}": its table "${cell.table}" was not found.`;
	const where = cell.row
		? `row "${cell.row.id}", column "${cell.column.label}"`
		: `column header "${cell.column.label}"`;
	return `Comment thread "${thread.id}": its cell was not found in the table "${tables[match.table].id}": ${where}.`;
}

/**
 * `comment-anchor` warnings for open threads whose heading or block cannot be
 * found in the doc. Text a component renders from props is invisible here, so
 * these are advisory. A thread on a table cell is looked up in `document`'s
 * tables with the resolver both clients run, so its warning is exact.
 */
export function anchorDiagnostics(
	tree: Root,
	document: AnchorTree,
	threads: CommentThread[],
	positions: ReadonlyMap<string, { line: number; column: number }> = new Map(),
): Diagnostic[] {
	const open = threads.filter((thread) => !thread.resolved);
	if (open.length === 0) return [];
	const collected = collectBlocks(tree);
	let tables: TableModel[] | undefined;
	const diagnostics: Diagnostic[] = [];
	for (const thread of open) {
		const position = positions.get(thread.id);
		const place = position ? { line: position.line, column: position.column } : {};
		if (thread.anchor.cell) {
			tables ??= tableModelsOf(document);
			const message = cellAnchorMessage(thread, tables);
			if (message !== undefined)
				diagnostics.push({ severity: "warning", code: "comment-anchor", message, ...place });
			continue;
		}
		const state = resolveAnchorStatically(collected, thread.anchor);
		if (state !== "detached" && state !== "section") continue;
		diagnostics.push({
			severity: "warning",
			code: "comment-anchor",
			message:
				state === "detached"
					? `Comment thread "${thread.id}": the heading "${thread.anchor.heading}" no longer exists.`
					: thread.anchor.heading === null
						? `Comment thread "${thread.id}": its text was not found before the first heading.`
						: `Comment thread "${thread.id}": its text was not found under the heading "${thread.anchor.heading}".`,
			...place,
		});
	}
	return diagnostics;
}
