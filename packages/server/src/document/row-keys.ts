import { dataTableModel } from "@mdxserve/shared/cell-anchor";

/**
 * The severity of a `DataTable` with no `rowKey`. A warning, not an error: the table falls back
 * to its first column, and an error would fail `mdxserve validate` on every document that had
 * a `DataTable` before `rowKey` existed.
 */
const MISSING_ROW_KEY_SEVERITY: "error" | "warning" = "warning";

interface RowKeyProblem {
	severity: "error" | "warning";
	code: "missing-row-key" | "invalid-row-key" | "duplicate-row-key";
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
		const first = (props.columns as { key: string }[])[0].key;
		return [
			{
				severity: MISSING_ROW_KEY_SEVERITY,
				code: "missing-row-key",
				message: `${label} has no rowKey, so a comment on one of its cells is found by the first column's value and can lose its row when that value changes. Add rowKey="…" naming the data field that identifies each row, for example rowKey="${first}".`,
			},
		];
	}
	const data = props.data as Record<string, unknown>[];
	const shown = model.columns.some((column) => column.key === declared);
	if (!shown && !data.some((record) => Object.hasOwn(record, declared))) {
		return [
			{
				severity: "warning",
				code: "invalid-row-key",
				message: `rowKey="${declared}" on ${label} names no column and no field of any row, so its rows are found by the first column's value. Set rowKey to the key of the field that identifies each row.`,
			},
		];
	}

	const problems: RowKeyProblem[] = [];
	const empty: number[] = [];
	const byId = new Map<string, number[]>();
	model.rows.forEach((row, index) => {
		if (row.id === "") empty.push(index);
		else byId.set(row.id, [...(byId.get(row.id) ?? []), index]);
	});
	if (empty.length > 0)
		problems.push({
			severity: "warning",
			code: "invalid-row-key",
			message: `${label} uses rowKey="${declared}", but ${rowList(empty)} ${empty.length === 1 ? "has" : "have"} no "${declared}", so a comment on ${empty.length === 1 ? "its cells" : "their cells"} is found by the rest of the row and can lose it. Give every row a "${declared}".`,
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
			severity: "warning",
			code: "duplicate-row-key",
			message: `${label} uses rowKey="${declared}", but ${named.join("; ")}${more}, so a comment on one of those rows is told apart from the others only by its other cells. Make each row's "${declared}" unique.`,
		});
	}
	return problems;
}
