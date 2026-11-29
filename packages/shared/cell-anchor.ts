/**
 * Comments on table cells: what a cell anchor stores, the tables of a document tree as plain
 * models, and how an anchor finds its cell again. Pure, with no zod, DOM or React, so the
 * server, the web client and the app run the same function on the same document tree.
 *
 * A cell is found by its table, its column (key, label, position) and its row: the row's id
 * (the text of one field), which occurrence of that id it is, and up to three other cells of
 * the row. Nothing here reads a view: sort, filter, unit and rounding never enter.
 */

export const CELL_ANCHOR_VERSION = 1;
export const MAX_TABLE_ID = 200;
/** `column.key` and `column.label`. */
export const MAX_COLUMN_TEXT = 120;
export const MAX_ROW_ID = 120;
export const MAX_CONTEXT = 3;
/** A context entry's column label and value. */
export const MAX_CONTEXT_TEXT = 80;
/** Equals the comments schema's `MAX_ANCHOR_TEXT`. */
export const MAX_VALUE_TEXT = 500;

export interface CellAnchor {
	version: typeof CELL_ANCHOR_VERSION;
	table: string;
	column: { key?: string; label: string; index: number };
	/** Absent on a column header's anchor. */
	row?: { id: string; occurrence: number; index: number };
	/** Other cells of the row; on a header, other column labels with no `value`. */
	context: { column: string; value?: string }[];
}

export interface TableModel {
	id: string;
	/** Per column: `key` for a DataTable, undefined for Markdown; `label` is its value text. */
	columns: { key?: string; label: string }[];
	/** Index of the key column or, for a `rowKey` field no column shows, -1. */
	keyColumn: number;
	/** `cells`: the value text of each column, in column order. */
	rows: { id: string; cells: string[] }[];
}

/**
 * A document tree, read structurally and defensively: `packages/shared` imports neither the
 * server's `DocumentTree` nor the clients' tree types, and both are assignable to this.
 */
export interface AnchorTree {
	children: readonly { type: string }[];
}

export type CellMatch =
	| { kind: "cell"; table: number; row: number | null; column: number; changed: boolean }
	| { kind: "table"; table: number }
	| { kind: "none" };

// ── text ────────────────────────────────────────────────────────────────────

/** Collapse runs of whitespace to one space, then trim. Equals the comments module's. */
function normalizeText(text: string): string {
	return text.replace(/\s+/g, " ").trim();
}

/** `text` normalized and cut to `limit` UTF-16 units, never splitting a surrogate pair, then trimmed at the end. */
function cutText(text: string, limit: number): string {
	let cut = normalizeText(text).slice(0, limit);
	const last = cut.charCodeAt(cut.length - 1);
	if (last >= 0xd800 && last <= 0xdbff) cut = cut.slice(0, -1);
	return cut.trimEnd();
}

/**
 * The comparison key of a cell's value: two values are equal when their keys are.
 * @internal Exported for its tests.
 */
export function valueKey(text: string): string {
	return cutText(text, MAX_VALUE_TEXT);
}

/**
 * The id of a row: the value text of its key field, cut to `MAX_ROW_ID`.
 * @internal Exported for its tests.
 */
export function rowKey(valueText: string): string {
	return cutText(valueText, MAX_ROW_ID);
}

/**
 * Twin Markdown tables (`-ambiguous-<n>`) are one family; any other id is its own.
 * @internal Exported for its tests.
 */
export function tableFamily(id: string): string {
	return id.startsWith("markdown-table-v2-") ? id.replace(/-ambiguous-\d+$/, "") : id;
}

const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;
/** A double tells apart every two decimals of at most this many significant digits. */
const EXACT_DIGITS = 15;

/** Whether a NUMBER has few enough significant digits for `Number` to keep them all. */
function exactNumber(text: string): boolean {
	const digits = text.replace(/e.*$/i, "").replace(/\D/g, "").replace(/^0+/, "").replace(/0+$/, "");
	return digits.length <= EXACT_DIGITS;
}
const SIMILARITY_CUT = 120;

function bigrams(text: string): Map<string, number> {
	const counts = new Map<string, number>();
	for (let index = 0; index + 1 < text.length; index++) {
		const pair = text.slice(index, index + 2);
		counts.set(pair, (counts.get(pair) ?? 0) + 1);
	}
	return counts;
}

/**
 * 0 to 1000: Sørensen–Dice over character bigrams, case-insensitive. 1000 only for equal
 * texts or equal numbers (`1234.50` and `1234.5`, within a double's 15 exact significant
 * digits, so two long ids never compare equal); any other pair scores at most 999, so a
 * case-only edit still counts as a change. Integers only, so every engine agrees.
 * @internal Exported for its tests.
 */
export function similarity(left: string, right: string): number {
	if (left === right) return 1000;
	const numeric = NUMBER.test(left) && NUMBER.test(right);
	if (numeric && exactNumber(left) && exactNumber(right) && Number(left) === Number(right))
		return 1000;
	const lower = left.toLowerCase().slice(0, SIMILARITY_CUT);
	const upper = right.toLowerCase().slice(0, SIMILARITY_CUT);
	if (lower.length < 2 || upper.length < 2) return 0;
	const leftPairs = bigrams(lower);
	const rightPairs = bigrams(upper);
	let shared = 0;
	for (const [pair, count] of leftPairs) shared += Math.min(count, rightPairs.get(pair) ?? 0);
	const score = Math.round((2000 * shared) / (lower.length - 1 + (upper.length - 1)));
	return Math.min(score, 999);
}

// ── table models ────────────────────────────────────────────────────────────

/** Builtins that draw their children (or a string `children` prop) inside their line of text. */
const PHRASING_BUILTINS = new Set(["Badge", "Kbd", "Tooltip"]);

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function inlineText(nodes: unknown, out: string[]): void {
	if (!Array.isArray(nodes)) return;
	for (const node of nodes) {
		if (!isRecord(node)) continue;
		switch (node.type) {
			case "text":
			case "inlineCode":
				if (typeof node.value === "string") out.push(node.value);
				break;
			case "emphasis":
			case "strong":
			case "delete":
			case "link":
			case "paragraph":
				inlineText(node.children, out);
				break;
			case "element":
				if (node.tag !== "br" && node.tag !== "img") inlineText(node.children, out);
				break;
			case "component": {
				if (typeof node.name !== "string" || !PHRASING_BUILTINS.has(node.name)) break;
				const children = Array.isArray(node.children) ? node.children : [];
				const props = isRecord(node.props) ? node.props : {};
				if (children.length > 0) inlineText(children, out);
				else if (typeof props.children === "string") out.push(props.children);
				break;
			}
			// A footnote reference adds nothing: its number changes when a footnote is added elsewhere.
			default:
				break;
		}
	}
}

/** The value text of a Markdown cell: its inline text as written, normalized. */
function markdownValueText(cell: unknown): string {
	const parts: string[] = [];
	inlineText(cell, parts);
	return normalizeText(parts.join(""));
}

/** The value text of a DataTable field, or undefined when it is not a string, number or null. */
function dataValueText(value: unknown): string | undefined {
	if (value === null || value === undefined) return "";
	if (typeof value === "string") return normalizeText(value);
	if (typeof value === "number" && Number.isFinite(value)) return String(value);
	return undefined;
}

function markdownModel(node: Record<string, unknown>): TableModel | null {
	if (typeof node.id !== "string" || !Array.isArray(node.head) || !Array.isArray(node.rows))
		return null;
	const columns = node.head.map((cell) => ({ label: markdownValueText(cell) }));
	const rows = node.rows.map((row: unknown) => {
		const source = Array.isArray(row) ? row : [];
		const cells = columns.map((_, index) => markdownValueText(source[index]));
		return { id: rowKey(cells[0] ?? ""), cells };
	});
	return { id: node.id, columns, keyColumn: 0, rows };
}

/**
 * The model of a `DataTable` component node's props, or null when they are not shaped as the
 * builtin's schema says (such a table does not render either).
 */
function dataTableModel(id: string, props: Record<string, unknown>): TableModel | null {
	const { columns: rawColumns, data } = props;
	if (!Array.isArray(rawColumns) || rawColumns.length === 0 || !Array.isArray(data)) return null;
	const columns: { key: string; label: string }[] = [];
	for (const column of rawColumns) {
		if (!isRecord(column) || typeof column.key !== "string" || typeof column.label !== "string")
			return null;
		columns.push({ key: column.key, label: normalizeText(column.label) });
	}
	const records: Record<string, unknown>[] = [];
	for (const record of data) {
		if (!isRecord(record)) return null;
		records.push(record);
	}
	const declared = typeof props.rowKey === "string" && props.rowKey !== "" ? props.rowKey : null;
	let field = columns[0].key;
	let keyColumn = 0;
	if (declared !== null) {
		const shown = columns.findIndex((column) => column.key === declared);
		if (shown >= 0) {
			field = declared;
			keyColumn = shown;
		} else if (records.some((record) => Object.hasOwn(record, declared))) {
			field = declared;
			keyColumn = -1;
		}
	}
	const rows: TableModel["rows"] = [];
	for (const record of records) {
		const cells: string[] = [];
		for (const column of columns) {
			const text = dataValueText(record[column.key]);
			if (text === undefined) return null;
			cells.push(text);
		}
		const keyText = dataValueText(record[field]);
		if (keyText === undefined) return null;
		rows.push({ id: rowKey(keyText), cells });
	}
	return { id, columns, keyColumn, rows };
}

/** Every table of a document tree, in document order, tables inside unselected tabs included. */
export function tableModelsOf(tree: AnchorTree): TableModel[] {
	const models: TableModel[] = [];
	const visit = (node: unknown): void => {
		if (!isRecord(node)) return;
		if (node.type === "table") {
			const model = markdownModel(node);
			if (model) models.push(model);
			return;
		}
		if (node.type === "component" && node.name === "DataTable") {
			const props = isRecord(node.props) ? node.props : {};
			const model = typeof node.id === "string" ? dataTableModel(node.id, props) : null;
			if (model) models.push(model);
			return;
		}
		if (Array.isArray(node.children)) for (const child of node.children) visit(child);
		if (Array.isArray(node.tabs))
			for (const tab of node.tabs) if (isRecord(tab)) visitAll(tab.children);
		if (Array.isArray(node.items))
			for (const item of node.items) if (isRecord(item)) visitAll(item.children);
	};
	const visitAll = (nodes: unknown): void => {
		if (Array.isArray(nodes)) for (const node of nodes) visit(node);
	};
	visitAll(tree.children);
	return models;
}

// ── capture ─────────────────────────────────────────────────────────────────

function occurrenceOf(table: TableModel, row: number): number {
	let occurrence = 0;
	for (let index = 0; index <= row; index++)
		if (table.rows[index].id === table.rows[row].id) occurrence += 1;
	return occurrence;
}

/**
 * The anchor for a cell (`row` null: the column header), with the value it was written on.
 * Null when the value is empty, the cell does not exist, or the table's id is too long to store.
 * @internal Exported for its tests; the clients capture with it once they offer cell comments.
 */
export function captureCell(
	table: TableModel,
	row: number | null,
	column: number,
): { cell: CellAnchor; value: string } | null {
	const shown = table.columns[column];
	if (!shown || table.id === "" || table.id.length > MAX_TABLE_ID) return null;
	if (row !== null && !table.rows[row]) return null;
	const value = row === null ? shown.label : table.rows[row].cells[column];
	if (value === "") return null;

	const stored: CellAnchor["column"] = {
		label: cutText(shown.label, MAX_COLUMN_TEXT),
		index: column,
	};
	if (shown.key !== undefined && shown.key !== "") {
		const key = cutText(shown.key, MAX_COLUMN_TEXT);
		if (key !== "") stored.key = key;
	}
	const context: CellAnchor["context"] = [];
	for (let index = 0; index < table.columns.length && context.length < MAX_CONTEXT; index++) {
		if (index === column) continue;
		const label = cutText(table.columns[index].label, MAX_CONTEXT_TEXT);
		if (label === "") continue;
		if (row === null) {
			context.push({ column: label });
			continue;
		}
		if (index === table.keyColumn) continue;
		const other = cutText(table.rows[row].cells[index], MAX_CONTEXT_TEXT);
		if (other !== "") context.push({ column: label, value: other });
	}
	const cell: CellAnchor = {
		version: CELL_ANCHOR_VERSION,
		table: table.id,
		column: stored,
		context,
	};
	if (row !== null)
		cell.row = { id: table.rows[row].id, occurrence: occurrenceOf(table, row), index: row };
	return { cell, value };
}

// ── resolution ──────────────────────────────────────────────────────────────

/** A row whose fuzzy score is below this is never taken. */
const ACCEPT = 700;
/** The best fuzzy row must lead every other by at least this much. */
const MARGIN = 100;

/** The column whose cut `text` equals `wanted`: the one at `index` among several, else the first; -1 for none. */
function pickColumn(
	table: TableModel,
	wanted: string,
	text: (column: TableModel["columns"][number]) => string | undefined,
	index: number,
): number {
	const matches: number[] = [];
	table.columns.forEach((column, position) => {
		const value = text(column);
		if (value !== undefined && cutText(value, MAX_COLUMN_TEXT) === wanted) matches.push(position);
	});
	if (matches.length === 0) return -1;
	return matches.includes(index) ? index : matches[0];
}

/** C1 by key, C2 by label, C3 by position when `allowIndex`. */
function findColumn(table: TableModel, stored: CellAnchor["column"], allowIndex: boolean): number {
	if (stored.key !== undefined) {
		const byKey = pickColumn(table, stored.key, (column) => column.key, stored.index);
		if (byKey >= 0) return byKey;
	}
	const byLabel = pickColumn(table, stored.label, (column) => column.label, stored.index);
	if (byLabel >= 0) return byLabel;
	return allowIndex && stored.index < table.columns.length ? stored.index : -1;
}

/**
 * The row found. `certain` is false when it was a guess: the re-key guard, or an id other rows
 * share where the row's value and context did not outscore every other row's (a tie-break
 * decided). Its unique id or the fuzzy match with its margin are certain.
 */
type RowFound = { row: number; certain: boolean };

function findRow(
	table: TableModel,
	column: number,
	cell: CellAnchor & { row: NonNullable<CellAnchor["row"]> },
	quote: string,
): RowFound | null {
	const wanted = valueKey(quote);
	// For each stored entry, the columns with its label: several when labels repeat. The
	// anchored column and the key column are never context, as in `captureCell`.
	const contextColumns = cell.context.map((entry) =>
		table.columns
			.map((candidate, index) => ({ candidate, index }))
			.filter(
				({ candidate, index }) =>
					index !== column &&
					index !== table.keyColumn &&
					cutText(candidate.label, MAX_CONTEXT_TEXT) === entry.column,
			)
			.map(({ index }) => index),
	);
	const value = (row: number) => similarity(valueKey(table.rows[row].cells[column] ?? ""), wanted);
	/**
	 * The mean similarity of the stored context entries to this row. Each entry takes the best
	 * matching column with its label that no earlier entry took, so entries under a repeated
	 * label are compared with distinct columns, as they were captured.
	 */
	const context = (row: number): number | undefined => {
		if (cell.context.length === 0) return undefined;
		const taken = new Set<number>();
		let total = 0;
		cell.context.forEach((entry, position) => {
			let best = -1;
			let bestScore = -1;
			for (const index of contextColumns[position]) {
				if (taken.has(index)) continue;
				const score = similarity(
					cutText(table.rows[row].cells[index], MAX_CONTEXT_TEXT),
					entry.value ?? "",
				);
				if (score > bestScore) {
					best = index;
					bestScore = score;
				}
			}
			if (best < 0) return;
			taken.add(best);
			total += bestScore;
		});
		return Math.floor(total / cell.context.length);
	};

	const group: number[] = [];
	table.rows.forEach((row, index) => {
		if (row.id === cell.row.id) group.push(index);
	});

	if (group.length === 1) {
		const [only] = group;
		if (value(only) < 1000 && cell.context.length >= 2 && (context(only) ?? 0) < 1000) {
			const intact = table.rows
				.map((_, index) => index)
				.filter((index) => index !== only && value(index) === 1000 && context(index) === 1000);
			if (intact.length === 1) return { row: intact[0], certain: false };
		}
		return { row: only, certain: true };
	}

	if (group.length > 1) {
		let best = -1;
		let bestKey: [number, number, number, number] | null = null;
		let runnerUp = -1;
		let occurrence = 0;
		for (const index of group) {
			occurrence += 1;
			const key: [number, number, number, number] = [
				value(index) + (context(index) ?? 0),
				occurrence === cell.row.occurrence ? 1 : 0,
				-Math.abs(index - cell.row.index),
				-index,
			];
			if (bestKey === null || compareKeys(key, bestKey) > 0) {
				if (bestKey !== null) runnerUp = Math.max(runnerUp, bestKey[0]);
				best = index;
				bestKey = key;
			} else runnerUp = Math.max(runnerUp, key[0]);
		}
		return { row: best, certain: (bestKey?.[0] ?? 0) > runnerUp };
	}

	let best = -1;
	let bestScore = -1;
	let runnerUp = -1;
	table.rows.forEach((row, index) => {
		const byId = similarity(row.id, cell.row.id);
		const around = context(index);
		const score =
			around === undefined
				? Math.floor((5 * byId + 5 * value(index)) / 10)
				: Math.floor((4 * byId + 3 * value(index) + 3 * around) / 10);
		if (score > bestScore) {
			runnerUp = bestScore;
			bestScore = score;
			best = index;
		} else if (score > runnerUp) runnerUp = score;
	});
	if (best < 0 || bestScore < ACCEPT || runnerUp > bestScore - MARGIN) return null;
	return { row: best, certain: true };
}

function compareKeys(left: readonly number[], right: readonly number[]): number {
	for (let index = 0; index < left.length; index++)
		if (left[index] !== right[index]) return left[index] - right[index];
	return 0;
}

type InTable =
	| {
			found: true;
			row: number | null;
			column: number;
			changed: boolean;
			/** Whether the row was found without a guess (`RowFound.certain`); a header always is. */
			certain: boolean;
	  }
	| { found: false };

function inTable(table: TableModel, cell: CellAnchor, quote: string, allowIndex: boolean): InTable {
	const column = findColumn(table, cell.column, allowIndex);
	if (column < 0) return { found: false };
	if (cell.row === undefined) {
		const changed = cutText(table.columns[column].label, MAX_COLUMN_TEXT) !== cell.column.label;
		return { found: true, row: null, column, changed, certain: true };
	}
	const found = findRow(table, column, cell as Parameters<typeof findRow>[2], quote);
	if (!found) return { found: false };
	const changed =
		similarity(valueKey(table.rows[found.row].cells[column] ?? ""), valueKey(quote)) < 1000;
	return { found: true, row: found.row, column, changed, certain: found.certain };
}

/**
 * Where a cell anchor is now. `quote` is the anchor's stored value. Inside its table's family
 * whenever that family is in `tables` (never another table); the table alone when the cell
 * is gone; `none` when the table is gone and no single other table holds the cell. Pure.
 */
export function resolveCell(
	cell: CellAnchor,
	quote: string,
	tables: readonly TableModel[],
): CellMatch {
	const family = tableFamily(cell.table);
	const twins: number[] = [];
	tables.forEach((table, index) => {
		if (tableFamily(table.id) === family) twins.push(index);
	});

	if (twins.length > 0) {
		const named = twins.find((index) => tables[index].id === cell.table) ?? twins[0];
		const found = twins
			.map((index) => ({ index, result: inTable(tables[index], cell, quote, true) }))
			.filter((entry) => entry.result.found);
		if (found.length === 0) return { kind: "table", table: named };
		const unchanged = found.filter((entry) => entry.result.found && !entry.result.changed);
		const candidates = unchanged.length > 0 ? unchanged : found;
		const pick = candidates.find((entry) => entry.index === named) ?? candidates[0];
		const result = pick.result as Extract<InTable, { found: true }>;
		return {
			kind: "cell",
			table: pick.index,
			row: result.row,
			column: result.column,
			changed: result.changed,
		};
	}

	// T2: the table's id is gone. Only a table that holds every stored context label, and
	// finds the cell without guessing, may take the thread; and only when it is the one.
	const header = cell.row === undefined;
	if (header && cell.context.length === 0) return { kind: "none" };
	const allowIndex = header || cell.context.length > 0;
	const qualifying: { index: number; result: Extract<InTable, { found: true }> }[] = [];
	tables.forEach((table, index) => {
		const labels = new Set(table.columns.map((column) => cutText(column.label, MAX_CONTEXT_TEXT)));
		if (!cell.context.every((entry) => labels.has(entry.column))) return;
		const result = inTable(table, cell, quote, allowIndex);
		if (!result.found) return;
		if (!result.certain) return;
		qualifying.push({ index, result });
	});
	if (qualifying.length !== 1) return { kind: "none" };
	const [{ index, result }] = qualifying;
	return {
		kind: "cell",
		table: index,
		row: result.row,
		column: result.column,
		changed: result.changed,
	};
}
