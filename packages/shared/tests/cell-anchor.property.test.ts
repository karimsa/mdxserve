import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import {
	captureCell,
	resolveCell,
	similarity,
	tableFamily,
	tableModelsOf,
	valueKey,
	type CellAnchor,
	type TableModel,
} from "../cell-anchor";
import { cellAnchorSchema } from "../cell-anchor-schema";
import { dataTable, markdownTable, type AnchorNode } from "./cell-anchor-fixtures";

/** Few letters, so values and ids collide often. */
const word = fc.stringMatching(/^[ab1 .]{0,4}$/);
const filled = fc.stringMatching(/^[ab1][ab1 .]{0,3}$/);

interface Shape {
	kind: "markdown" | "data";
	id: string;
	labels: string[];
	rows: string[][];
}

/** A table of 1 to 5 columns and 0 to 8 rows, either kind; Markdown ids are of one family. */
const shape: fc.Arbitrary<Shape> = fc
	.record({
		kind: fc.constantFrom<"markdown" | "data">("markdown", "data"),
		width: fc.integer({ min: 1, max: 5 }),
		height: fc.integer({ min: 0, max: 8 }),
	})
	.chain(({ kind, width, height }) =>
		fc.record({
			kind: fc.constant(kind),
			id: fc.constant(kind === "markdown" ? "markdown-table-v2-fam" : "perf"),
			labels: fc.array(word, { minLength: width, maxLength: width }),
			rows: fc.array(fc.array(word, { minLength: width, maxLength: width }), {
				minLength: height,
				maxLength: height,
			}),
		}),
	);

function nodeOf(table: Shape, columnOrder?: number[]): AnchorNode {
	const order = columnOrder ?? table.labels.map((_, index) => index);
	if (table.kind === "markdown")
		return markdownTable(
			table.id,
			table.labels,
			table.rows.map((row) => row),
		);
	return dataTable(
		table.id,
		order.map((index) => ({ key: `k${index}`, label: table.labels[index] })),
		table.rows.map((row) => Object.fromEntries(row.map((value, index) => [`k${index}`, value]))),
		"k0",
	);
}

function modelOf(node: AnchorNode): TableModel {
	const [model] = tableModelsOf({ children: [node] });
	return model;
}

/** A table with a filled cell picked in it: `row` null for a header. */
const anchored = shape.chain((table) =>
	fc.record({
		table: fc.constant(table),
		row: fc.option(fc.integer({ min: 0, max: Math.max(0, table.rows.length - 1) }), { nil: null }),
		column: fc.integer({ min: 0, max: table.labels.length - 1 }),
	}),
);

function captureFrom(table: Shape, row: number | null, column: number) {
	if (row !== null && row >= table.rows.length) return null;
	return captureCell(modelOf(nodeOf(table)), row, column);
}

/** Rows with distinct ids in the key column (column 0 for both kinds here). */
const distinct = (table: Shape) =>
	new Set(table.rows.map((row) => valueKey(row[0]))).size === table.rows.length;

const anyAnchor: fc.Arbitrary<CellAnchor> = fc.record(
	{
		version: fc.constant(1 as const),
		table: fc.constantFrom(
			"perf",
			"markdown-table-v2-fam",
			"markdown-table-v2-fam-ambiguous-1",
			"x",
		),
		column: fc.record(
			{
				key: fc.constantFrom("k0", "k1", "zz"),
				label: word,
				index: fc.integer({ min: 0, max: 9999 }),
			},
			{ requiredKeys: ["label", "index"] },
		),
		row: fc.record({
			id: word,
			occurrence: fc.integer({ min: 1, max: 5 }),
			index: fc.integer({ min: 0, max: 20 }),
		}),
		context: fc.array(fc.record({ column: filled, value: fc.option(word, { nil: undefined }) }), {
			maxLength: 3,
		}),
	},
	{ requiredKeys: ["version", "table", "column", "context"] },
);

describe("resolveCell properties", () => {
	it("P1: is deterministic and never throws", () => {
		fc.assert(
			fc.property(anyAnchor, word, fc.array(shape, { maxLength: 3 }), (cell, quote, tables) => {
				const models = tableModelsOf({ children: tables.map((table) => nodeOf(table)) });
				const first = resolveCell(cell, quote, models);
				expect(resolveCell(cell, quote, models)).toEqual(first);
				if (first.kind !== "none") expect(models[first.table]).toBeDefined();
			}),
		);
	});

	it("P2: a captured cell resolves to itself, unchanged, even among repeated ids", () => {
		fc.assert(
			fc.property(anchored, ({ table, row, column }) => {
				const captured = captureFrom(table, row, column);
				if (!captured) return;
				expect(cellAnchorSchema.safeParse(captured.cell).success).toBe(true);
				expect(resolveCell(captured.cell, captured.value, [modelOf(nodeOf(table))])).toEqual({
					kind: "cell",
					table: 0,
					row,
					column,
					changed: false,
				});
			}),
		);
	});

	it("P3: any order of distinct rows finds the same id; any order of DataTable columns the same key", () => {
		fc.assert(
			fc.property(
				anchored.filter(({ table, row }) => row !== null && distinct(table)),
				fc.infiniteStream(fc.nat()),
				({ table, row, column }, randomness) => {
					const captured = captureFrom(table, row, column);
					if (!captured || row === null) return;
					const iterator = randomness[Symbol.iterator]();
					const shuffle = <Item>(items: Item[]) =>
						items
							.map((item) => ({ item, sort: iterator.next().value as number }))
							.sort((left, right) => left.sort - right.sort)
							.map(({ item }) => item);
					const rows = shuffle(table.rows);
					const columnOrder = shuffle(table.labels.map((_, index) => index));
					const node = nodeOf({ ...table, rows }, table.kind === "data" ? columnOrder : undefined);
					const result = resolveCell(captured.cell, captured.value, [modelOf(node)]);
					expect(result.kind).toBe("cell");
					if (result.kind !== "cell" || result.row === null) return;
					expect(modelOf(node).rows[result.row].id).toBe(captured.cell.row?.id);
					if (table.kind === "data") expect(columnOrder[result.column]).toBe(column);
				},
			),
		);
	});

	it("P4: inserting or deleting other rows never changes the row found; deleting it never finds an unrelated id", () => {
		fc.assert(
			fc.property(
				anchored.filter(({ row }) => row !== null),
				fc.array(fc.array(word, { minLength: 5, maxLength: 5 }), { maxLength: 4 }),
				fc.array(fc.boolean(), { minLength: 8, maxLength: 8 }),
				fc.array(fc.nat(), { minLength: 4, maxLength: 4 }),
				({ table, row, column }, extra, keep, places) => {
					const captured = captureFrom(table, row, column);
					if (!captured || row === null) return;
					const width = table.labels.length;
					const storedId = captured.cell.row?.id ?? "";
					const inserted = extra
						.map((cells) => cells.slice(0, width))
						.filter((cells) => valueKey(cells[0]) !== storedId);
					const rows = table.rows.filter((_, index) => index === row || keep[index]);
					inserted.forEach((cells, index) =>
						rows.splice(places[index] % (rows.length + 1), 0, cells),
					);
					const model = modelOf(nodeOf({ ...table, rows }));
					const result = resolveCell(captured.cell, captured.value, [model]);
					expect(result.kind).toBe("cell");
					if (result.kind === "cell" && result.row !== null)
						expect(model.rows[result.row].id).toBe(storedId);

					if (!distinct(table)) return;
					const without = modelOf(
						nodeOf({ ...table, rows: table.rows.filter((_, index) => index !== row) }),
					);
					const gone = resolveCell(captured.cell, captured.value, [without]);
					if (gone.kind === "cell" && gone.row !== null)
						expect(similarity(without.rows[gone.row].id, storedId)).toBeGreaterThan(0);
				},
			),
		);
	});

	it("P5: never resolves into another table family while its own is in the document", () => {
		const otherId = fc.constantFrom(
			"markdown-table-v2-other",
			"markdown-table-v2-zz-ambiguous-0",
			"costs",
			"fam",
		);
		fc.assert(
			fc.property(
				anchored,
				fc.array(fc.tuple(shape, otherId), { maxLength: 4 }),
				fc.nat(),
				({ table, row, column }, others, place) => {
					const captured = captureFrom(table, row, column);
					if (!captured) return;
					const nodes = others.map(([other, id]) => nodeOf({ ...other, id }));
					nodes.splice(place % (nodes.length + 1), 0, nodeOf(table));
					const models = tableModelsOf({ children: nodes });
					const result = resolveCell(captured.cell, captured.value, models);
					expect(result.kind).not.toBe("none");
					if (result.kind !== "none")
						expect(tableFamily(models[result.table].id)).toBe(tableFamily(captured.cell.table));
				},
			),
		);
	});

	it("P7: changing only the anchored value keeps the cell and marks it changed", () => {
		fc.assert(
			fc.property(
				anchored.filter(({ table, row, column }) => row !== null && column > 0 && distinct(table)),
				word,
				({ table, row, column }, next) => {
					const captured = captureFrom(table, row, column);
					if (!captured || row === null) return;
					if (similarity(valueKey(next), valueKey(captured.value)) === 1000) return;
					const rows = table.rows.map((cells, index) =>
						index === row ? cells.map((value, at) => (at === column ? next : value)) : cells,
					);
					expect(
						resolveCell(captured.cell, captured.value, [modelOf(nodeOf({ ...table, rows }))]),
					).toEqual({
						kind: "cell",
						table: 0,
						row,
						column,
						changed: true,
					});
				},
			),
		);
	});
});

describe("similarity properties", () => {
	it("P8: is symmetric, 1000 for equal texts, and within 0 to 1000", () => {
		fc.assert(
			fc.property(fc.string({ maxLength: 200 }), fc.string({ maxLength: 200 }), (left, right) => {
				const score = similarity(left, right);
				expect(similarity(right, left)).toBe(score);
				expect(Number.isInteger(score)).toBe(true);
				expect(score).toBeGreaterThanOrEqual(0);
				expect(score).toBeLessThanOrEqual(1000);
				expect(similarity(left, left)).toBe(1000);
			}),
		);
	});
});

describe("capture properties", () => {
	it("P9: a stored cell adds at most 1,100 characters of YAML values, whatever the row", () => {
		const long = fc.string({ unit: "grapheme", minLength: 1, maxLength: 400 });
		fc.assert(
			fc.property(
				fc.string({ minLength: 1, maxLength: 200 }),
				fc.array(fc.tuple(long, long, long), { minLength: 1, maxLength: 40 }),
				fc.nat(),
				fc.boolean(),
				(id, columns, pick, header) => {
					const node = dataTable(
						id,
						columns.map(([key, label]) => ({ key, label })),
						[Object.fromEntries(columns.map(([key, , value]) => [key, value]))],
					);
					const model = modelOf(node);
					if (!model) return;
					const captured = captureCell(model, header ? null : 0, pick % columns.length);
					if (!captured) return;
					expect(cellAnchorSchema.safeParse(captured.cell).success).toBe(true);
					const total = (value: unknown): number => {
						if (typeof value === "string") return value.length;
						if (typeof value === "number") return String(value).length;
						if (Array.isArray(value))
							return value.reduce((sum: number, item) => sum + total(item), 0);
						if (typeof value === "object" && value !== null)
							return Object.values(value).reduce((sum: number, item) => sum + total(item), 0);
						return 0;
					};
					// The row's index and occurrence are at most 1,000,000 each: 14 characters.
					expect(total(captured.cell)).toBeLessThanOrEqual(1100);
				},
			),
		);
	});
});
