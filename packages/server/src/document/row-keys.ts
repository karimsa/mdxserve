import { dataTableModel, rowKey, type TableModel } from "@mdxserve/shared/cell-anchor";

/**
 * The codes below, every one an error for `mdxserve validate` (it exits 1). None of them stops
 * a reader: the table renders, sorts, filters and takes cell comments with the fallback row id,
 * and an editor save is never refused for one (`introducedErrors`).
 */
export const ROW_KEY_CODES = ["missing-row-key", "invalid-row-key", "duplicate-row-key"] as const;

/** The severity of every row key problem, in one place. */
const ROW_KEY_SEVERITY: "error" | "warning" = "error";

interface RowKeyProblem {
	severity: "error" | "warning";
	code: (typeof ROW_KEY_CODES)[number];
	message: string;
}

/** At most this many rows or values are named in one message. */
const NAMED = 3;

function rowList(rows: readonly number[]): string {
	if (rows.length === 1) return `row ${rows[0] + 1}`;
	const named = rows.slice(0, NAMED).map((row) => String(row + 1));
	const rest = rows.length - named.length;
	const last = rest > 0 ? `${rest} more` : named.pop();
	return `rows ${named.join(", ")} and ${last}`;
}

/**
 * The first shown column, other than `except`, whose value is filled and distinct in every
 * row, read as row ids are. Undefined when there is none or the table has no rows.
 */
function uniqueColumn(model: TableModel, except?: string): string | undefined {
	if (model.rows.length === 0) return undefined;
	return model.columns.find((column, index) => {
		if (column.key === undefined || column.key === except) return false;
		const ids = model.rows.map((row) => rowKey(row.cells[index]));
		return !ids.includes("") && new Set(ids).size === ids.length;
	})?.key;
}

/** The fix to suggest: a column that already identifies each row, else a new `id` field. */
function suggestion(model: TableModel, except?: string): string {
	const unique = uniqueColumn(model, except);
	if (unique !== undefined)
		return `Add rowKey="${unique}": the "${unique}" column has a different value in every row.`;
	return 'No column has a different value in every row: add a field such as id: "…" with a unique value to every row (no column needs to show it) and set rowKey="id".';
}

/** `, or use rowKey="<column>"` when another column already identifies each row. */
function alternative(model: TableModel, declared: string): string {
	const unique = uniqueColumn(model, declared);
	return unique === undefined ? "" : `, or use rowKey="${unique}", whose values are all different`;
}

/**
 * What is wrong with how a `DataTable`'s rows are identified, from its checked props. A row's
 * id is what a comment on one of its cells is found by (`packages/shared/cell-anchor.ts`), so
 * these read the rows exactly as the resolver does. Props that do not form a table say nothing:
 * their own diagnostics already did. Every fallback keeps the table rendering as before.
 */
export function rowKeyProblems(id: string, props: Record<string, unknown>): RowKeyProblem[] {
	const model = dataTableModel(id, props);
	if (!model) return [];
	const label = `<DataTable id="${id}">`;
	const declared = props.rowKey;
	if (typeof declared !== "string") {
		return [
			{
				severity: ROW_KEY_SEVERITY,
				code: "missing-row-key",
				message: `${label} has no rowKey, the data field whose value identifies each row. ${suggestion(model)} Readers still see the table; until then a comment on one of its cells is found by the first column's value.`,
			},
		];
	}
	const data = props.data as Record<string, unknown>[];
	const shown = model.columns.some((column) => column.key === declared);
	if (!shown && !data.some((record) => Object.hasOwn(record, declared))) {
		return [
			{
				severity: ROW_KEY_SEVERITY,
				code: "invalid-row-key",
				message: `rowKey="${declared}" on ${label} names no column and no field of any row, so its rows are found by the first column's value. ${suggestion(model).replace("Add rowKey=", "Use rowKey=")}`,
			},
		];
	}

	const problems: RowKeyProblem[] = [];
	const empty: number[] = [];
	const byId = new Map<string, number[]>();
	model.rows.forEach((row, index) => {
		if (row.id === "") empty.push(index);
		else {
			const rows = byId.get(row.id);
			if (rows) rows.push(index);
			else byId.set(row.id, [index]);
		}
	});
	if (empty.length > 0)
		problems.push({
			severity: ROW_KEY_SEVERITY,
			code: "invalid-row-key",
			message: `${label} uses rowKey="${declared}", but ${rowList(empty)} ${empty.length === 1 ? "has" : "have"} no "${declared}", so a comment on ${empty.length === 1 ? "its cells" : "their cells"} is found by the rest of the row and can lose it. Give every row a "${declared}"${alternative(model, declared)}.`,
		});
	const repeated = [...byId].filter(([, rows]) => rows.length > 1);
	if (repeated.length > 0) {
		const named = repeated
			.slice(0, NAMED)
			.map(
				([value, rows]) =>
					`${rowList(rows)} ${rows.length === 2 ? "both" : "all"} have ${JSON.stringify(value)}`,
			);
		const more =
			repeated.length > NAMED ? `, and ${repeated.length - NAMED} more values repeat` : "";
		problems.push({
			severity: ROW_KEY_SEVERITY,
			code: "duplicate-row-key",
			message: `${label} uses rowKey="${declared}", but ${named.join("; ")}${more}, so a comment on one of those rows is told apart from the others only by its other cells. Make each row's "${declared}" unique${alternative(model, declared)}.`,
		});
	}
	return problems;
}
