import { captureCell, resolveCell, type CellAnchor } from "@mdxserve/shared/cell-anchor";
import {
	headingKey,
	MAX_ANCHOR_TEXT,
	normalizeText,
	resolveAnchor,
	type AnchorFields,
	type Resolution,
	type ResolveIndex,
	type ResolveTable,
	type TextResolution,
} from "./anchor";

/*
 * Comments on table cells, for both clients: where a thread is when the document has tables
 * (`resolveThread`), the anchor a comment on a cell stores (`cellAnchorFields`), the cell anchor
 * an older text-anchored thread gets on its next write (`cellUpgrade`), and the cell's name in
 * the thread list (`cellLabel`). The matching itself is `@mdxserve/shared/cell-anchor`, which the
 * server's `validate` runs too.
 */

/** The cut `captureAnchor` makes, never ending on half a surrogate pair. */
function firstChars(text: string): string {
	let cut = text.slice(0, MAX_ANCHOR_TEXT);
	const last = cut.charCodeAt(cut.length - 1);
	if (last >= 0xd800 && last <= 0xdbff) cut = cut.slice(0, -1);
	return cut.trimEnd();
}

/** The last characters `captureAnchor` keeps as `block`, never starting on half a surrogate pair. */
function lastChars(text: string): string {
	let cut = text.slice(-MAX_ANCHOR_TEXT);
	const start = cut.charCodeAt(0);
	if (start >= 0xdc00 && start <= 0xdfff) cut = cut.slice(1);
	return cut.trimStart();
}

/** The table with this id, the first when ids repeat (which the server reports). */
function tableById(index: ResolveIndex, id: string): ResolveTable | undefined {
	return index.tables?.find((table) => table.model.id === id);
}

/**
 * The anchor of a comment on a cell (`row` null: the column header): the cell anchor, and its
 * value as written as `quote` and `block`. Null when the cell is empty or cannot take one.
 */
export function cellAnchorFields(
	table: ResolveTable,
	row: number | null,
	column: number,
): AnchorFields | null {
	const captured = captureCell(table.model, row, column);
	if (!captured) return null;
	const value = normalizeText(captured.value);
	return {
		heading: table.heading,
		block: lastChars(value),
		quote: firstChars(value),
		cell: captured.cell,
	};
}

/** Where a thread with no anchor in the text sits: its section's heading, or detached. */
function sectionOf(anchor: AnchorFields, index: ResolveIndex): Resolution {
	if (anchor.heading === null) return { state: "section", block: -1 };
	const key = headingKey(anchor.heading);
	const heading = index.headings.find((candidate) => candidate.key === key);
	return heading ? { state: "section", block: heading.block } : { state: "detached" };
}

/** Each table cell that is a block, by its block. */
const cellBlocks = new WeakMap<
	readonly ResolveTable[],
	Map<number, { table: ResolveTable; row: number | null; column: number }>
>();

function cellOfBlock(tables: readonly ResolveTable[], block: number) {
	let byBlock = cellBlocks.get(tables);
	if (!byBlock) {
		byBlock = new Map();
		for (const table of tables)
			for (const [key, position] of table.cells) {
				const [row, column] = key.split(":").map(Number);
				byBlock.set(position, { table, row: row === -1 ? null : row, column });
			}
		cellBlocks.set(tables, byBlock);
	}
	return byBlock.get(block);
}

/** A text resolution on a block that is a table cell, as that whole cell. */
function asCell(resolution: TextResolution, tables: readonly ResolveTable[]): Resolution | null {
	if (resolution.state !== "exact" && resolution.state !== "block") return null;
	const found = cellOfBlock(tables, resolution.block);
	if (!found) return null;
	return {
		state: "cell",
		block: resolution.block,
		table: found.table.model.id,
		row: found.row,
		column: found.column,
		changed: false,
	};
}

/**
 * The index with each table cell's block text replaced by the cell's value as written, which
 * is what a comment on that cell was made on wherever the cell shows another text (the web
 * shows `1.5 s` for `1500ms`).
 */
const valueIndexes = new WeakMap<ResolveIndex, ResolveIndex>();

function valueIndex(index: ResolveIndex, tables: readonly ResolveTable[]): ResolveIndex {
	const known = valueIndexes.get(index);
	if (known) return known;
	const blocks = [...index.blocks];
	for (const table of tables)
		for (const [key, position] of table.cells) {
			const [row, column] = key.split(":").map(Number);
			const text =
				row === -1 ? table.model.columns[column]?.label : table.model.rows[row]?.cells[column];
			if (text !== undefined && blocks[position])
				blocks[position] = { ...blocks[position], text: normalizeText(text) };
		}
	const built = { ...index, blocks };
	valueIndexes.set(index, built);
	return built;
}

/**
 * Where a thread is in the document. With `index.tables`, a cell anchor is found by its row and
 * column (`resolveCell`): on its cell, on its table when the cell is gone, else on its section
 * (its text is never looked for among paragraphs), and a text anchor that lands in a table cell
 * highlights that whole cell. Without them, `resolveAnchor`.
 */
export function resolveThread(anchor: AnchorFields, index: ResolveIndex): Resolution {
	const tables = index.tables;
	if (!tables) return resolveAnchor(anchor, index);
	if (anchor.cell) {
		const match = resolveCell(
			anchor.cell,
			anchor.quote,
			tables.map((table) => table.model),
		);
		if (match.kind === "none") return sectionOf(anchor, index);
		const table = tables[match.table];
		if (match.kind === "table")
			return { state: "table", block: table.block, table: table.model.id };
		return {
			state: "cell",
			block: table.cells.get(`${match.row ?? -1}:${match.column}`) ?? table.block,
			table: table.model.id,
			row: match.row,
			column: match.column,
			changed: match.changed,
		};
	}
	const shown = resolveAnchor(anchor, index);
	const onCell = asCell(shown, tables);
	if (onCell) return onCell;
	if (shown.state === "exact" || shown.state === "block") return shown;
	// Not in the text as shown: the cells' values as written, where only a cell counts.
	if (!tables.some((table) => table.cells.size > 0)) return shown;
	return asCell(resolveAnchor(anchor, valueIndex(index, tables)), tables) ?? shown;
}

/**
 * The cell anchor a thread anchored by text gets on its next reply, edit or resolve: the cell it
 * was found on, and that cell's value. Undefined for a thread with a cell anchor or not on a cell.
 */
export function cellUpgrade(
	anchor: AnchorFields,
	resolution: Resolution | undefined,
	index: ResolveIndex,
): { cell: CellAnchor; value: string } | undefined {
	if (anchor.cell || resolution?.state !== "cell") return undefined;
	const table = tableById(index, resolution.table);
	const fields = table ? cellAnchorFields(table, resolution.row, resolution.column) : null;
	return fields?.cell ? { cell: fields.cell, value: fields.quote } : undefined;
}

/**
 * Which cell a thread is on, under its quote ("Search · Monthly cost", "Monthly cost · column
 * header"): from its cell anchor, or from the cell a text anchor was found on. Null otherwise.
 */
export function cellLabel(
	anchor: AnchorFields,
	resolution: Resolution | undefined,
	index: ResolveIndex | null,
): string | null {
	const cell = anchor.cell ?? (index ? cellUpgrade(anchor, resolution, index)?.cell : undefined);
	if (!cell) return null;
	const column = cell.column.label || `Column ${cell.column.index + 1}`;
	if (!cell.row) return `${column} · column header`;
	return `${cell.row.id || `Row ${cell.row.index + 1}`} · ${column}`;
}
