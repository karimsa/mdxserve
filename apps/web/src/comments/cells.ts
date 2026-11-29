import type { DocumentTree } from "@karimsa/mdxserve/src/document/schema";
import { tableModelsOf } from "@mdxserve/shared/cell-anchor";
import type { AnchorFields, ResolveIndex, ResolveTable } from "@mdxserve/client/comments/anchor";
import {
	cellAnchorFields,
	cellLabel,
	cellUpgrade,
	resolveThread,
} from "@mdxserve/client/comments/cells";
import { queryClient, trpc } from "../api";
import {
	collectDoc,
	findArticle,
	resolveIndexOf,
	resolveInDom,
	type DomDoc,
	type DomResolution,
} from "./dom";

/*
 * Comments on table cells in the browser, loaded only once a document with a table has threads
 * or a selection starts in a table cell, so none of it (or `@mdxserve/shared/cell-anchor`) is in
 * the entry chunk. The tables are read from the document tree in the query cache, never from
 * what a cell shows, so the reader's sort, filter, unit and rounding change nothing; the DOM is
 * read only to find a cell's `td` or `th` (`data-table-id`, `data-row`, `data-column`).
 */

/** The document tree this tab has for `path`, from the query cache. */
function treeOf(path: string): DocumentTree | undefined {
	return queryClient.getQueryData(trpc.getDocument.queryKey({ path }))?.document;
}

/** The wrapper of the table with this id. Ids are compared as text: no selector escaping. */
function wrapperOf(article: Element, id: string): Element | undefined {
	return [...article.querySelectorAll("[data-table-id]")].find(
		(element) => element.getAttribute("data-table-id") === id,
	);
}

/** A cell's `td`, or its column header's `th` (`row` null); undefined when it is not drawn. */
function cellElement(wrapper: Element | undefined, row: number | null, column: number) {
	if (!wrapper) return undefined;
	const selector =
		row === null
			? `thead th[data-column="${column}"]`
			: `tbody td[data-row="${row}"][data-column="${column}"]`;
	return wrapper.querySelector(selector) ?? undefined;
}

/**
 * The resolve index of the page with its tables: each table's model from the document tree,
 * the first block of its wrapper, the block of each of its `td` and `th`, and its section.
 */
export function cellsIndexOf(doc: DomDoc, path: string): ResolveIndex {
	const index = resolveIndexOf(doc);
	const tree = treeOf(path);
	if (!tree) return index;
	const positions = new Map(doc.blocks.map((block, position) => [block.el, position]));
	const tables = tableModelsOf(tree).map((model): ResolveTable => {
		const wrapper = wrapperOf(doc.article, model.id);
		const cells = new Map<string, number>();
		let first = -1;
		for (const element of wrapper?.querySelectorAll("td[data-row], th[data-column]") ?? []) {
			const position = positions.get(element);
			if (position === undefined) continue;
			if (first === -1 || position < first) first = position;
			const column = element.getAttribute("data-column");
			const row = element.tagName === "TH" ? "-1" : element.getAttribute("data-row");
			if (column !== null && row !== null) cells.set(`${row}:${column}`, position);
		}
		const section = first === -1 ? -1 : doc.blocks[first].section;
		return {
			model,
			block: first === -1 ? doc.blocks.length : first,
			cells,
			heading: section === -1 ? null : doc.headings[section].key,
		};
	});
	return { ...index, tables };
}

/** Where a thread is on the page, which cell it names, and the cell anchor its next write gives it. */
export interface CellResolution extends DomResolution {
	label: string | null;
	note?: string;
	upgrade?: { cell: NonNullable<AnchorFields["cell"]>; value: string };
}

/** `resolveInDom` with the page's tables: a thread on a cell highlights that cell's value. */
export function resolveWithCells(
	doc: DomDoc,
	index: ResolveIndex,
	anchor: AnchorFields,
): CellResolution {
	const resolution = resolveThread(anchor, index);
	const extra = {
		label: cellLabel(anchor, resolution, index),
		upgrade: cellUpgrade(anchor, resolution, index),
		note:
			resolution.state === "table"
				? "Original cell not found. Showing on the table."
				: resolution.state === "cell" && resolution.changed
					? "This cell has changed since the comment was written."
					: undefined,
	};
	if (resolution.state === "exact" || resolution.state === "block")
		// Text outside the tables: drawn as text anchors always were.
		return { ...resolveInDom(doc, index, anchor), ...extra };
	if (resolution.state === "section")
		return {
			resolution,
			range: null,
			scrollTarget: resolution.block === -1 ? doc.article : doc.blocks[resolution.block].el,
			...extra,
		};
	if (resolution.state === "detached")
		return { resolution, range: null, scrollTarget: null, ...extra };
	const wrapper = wrapperOf(doc.article, resolution.table);
	if (resolution.state === "table")
		return { resolution, range: null, scrollTarget: wrapper ?? doc.article, ...extra };
	// A row the reader's filter hides has no `td`: no highlight, and the table to scroll to.
	const element = cellElement(wrapper, resolution.row, resolution.column);
	const value = element?.querySelector(
		resolution.row === null ? ".data-table-heading > span:first-child" : ".data-table-value",
	);
	let range: Range | null = null;
	if (value) {
		range = value.ownerDocument.createRange();
		range.selectNodeContents(value);
	}
	return { resolution, range, scrollTarget: element ?? wrapper ?? doc.article, ...extra };
}

/**
 * The anchor of a comment on the whole table cell or column header a selection starts in, by
 * its row and column; null when that cell takes none (empty, a group header). Undefined when
 * the selection does not start in a table cell, so it is anchored by its text.
 */
export function captureCellSelection(
	selection: Selection | null,
	path: string,
	article = findArticle(),
): AnchorFields | null | undefined {
	if (!selection || selection.rangeCount === 0 || !article) return undefined;
	const doc = collectDoc(article);
	const range = selection.getRangeAt(0);
	if (range.collapsed || !doc.article.contains(range.startContainer)) return undefined;
	const start =
		range.startContainer instanceof Element
			? range.startContainer
			: range.startContainer.parentElement;
	const cell = start?.closest("td, th");
	const wrapper = cell?.closest("[data-table-id]");
	if (!cell || !wrapper || !doc.article.contains(wrapper)) return undefined;
	const column = Number(cell.getAttribute("data-column") ?? Number.NaN);
	const row = cell.tagName === "TH" ? null : Number(cell.getAttribute("data-row") ?? Number.NaN);
	if (!Number.isInteger(column) || (row !== null && !Number.isInteger(row))) return null;
	const id = wrapper.getAttribute("data-table-id");
	const table = cellsIndexOf(doc, path).tables?.find((candidate) => candidate.model.id === id);
	return table ? cellAnchorFields(table, row, column) : null;
}

/** Calls `changed` whenever a table's body rows change: the reader's sort and filter move or replace them. */
export function watchTables(article: Element, changed: () => void): () => void {
	const observer = new MutationObserver((records) => {
		if (records.some((record) => (record.target as Element).closest?.("[data-table-id] tbody")))
			changed();
	});
	observer.observe(article, { childList: true, subtree: true });
	return () => observer.disconnect();
}
