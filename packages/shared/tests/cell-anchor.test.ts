import { describe, expect, it } from "vitest";
import {
	captureCell,
	resolveCell,
	rowKey,
	similarity,
	tableFamily,
	tableModelsOf,
	valueKey,
	type CellAnchor,
	type TableModel,
} from "../cell-anchor";
import { cellAnchorSchema } from "../cell-anchor-schema";
import { dataTable, markdownTable } from "./cell-anchor-fixtures";

const services = markdownTable(
	"markdown-table-v2-abc",
	["Service", "Requests", "Success", "Mean", "Cost"],
	[
		["Search", "12000", "0.998", "120", "1234.5"],
		["Checkout", "800", "0.95", "340", "88"],
		["Profile", "4100", "0.99", "95", "12"],
	],
);

function models(...nodes: object[]): TableModel[] {
	return tableModelsOf({ children: nodes as never });
}

function capture(table: TableModel, row: number | null, column: number) {
	const captured = captureCell(table, row, column);
	if (!captured) throw new Error("not commentable");
	return captured;
}

describe("tableModelsOf", () => {
	it("models a Markdown table: labels, value text, the leftmost cell as the row id, padded rows", () => {
		const [model] = models(
			markdownTable("markdown-table-v2-x", ["Name", "Value"], [["  East ", "1"], ["West"]]),
		);
		expect(model).toEqual({
			id: "markdown-table-v2-x",
			columns: [{ label: "Name" }, { label: "Value" }],
			keyColumn: 0,
			rows: [
				{ id: "East", cells: ["East", "1"] },
				{ id: "West", cells: ["West", ""] },
			],
		});
	});

	it("reads a Markdown cell's text as written: marks, code, links and phrasing builtins, never footnote numbers", () => {
		const cell = [
			{ type: "strong", children: [{ type: "text", value: "Fast" }] },
			{ type: "text", value: " " },
			{ type: "inlineCode", value: "p95" },
			{ type: "footnoteReference", label: "1" },
			{ type: "link", href: "#", title: null, children: [{ type: "text", value: " docs" }] },
			{ type: "component", id: null, name: "Badge", props: { children: " beta" }, children: [] },
			{ type: "element", id: null, tag: "br", attrs: {}, children: [] },
			{ type: "image", src: "a.png", alt: "chart", title: null },
		];
		const [model] = models({
			type: "table",
			id: "markdown-table-v2-y",
			persist: true,
			align: [null],
			head: [[{ type: "text", value: "Note" }]],
			rows: [[cell]],
		});
		expect(model.rows[0].cells[0]).toBe("Fast p95 docs beta");
	});

	it("models a DataTable: keys, value text of strings, numbers and nulls, and the rowKey column", () => {
		const [model] = models(
			dataTable(
				"perf",
				[
					{ key: "service", label: "Service" },
					{ key: "share", label: "Share" },
				],
				[{ service: "Search", share: 0.15 }, { service: "Cart", share: null }, { service: "Ads" }],
				"service",
			),
		);
		expect(model).toEqual({
			id: "perf",
			columns: [
				{ key: "service", label: "Service" },
				{ key: "share", label: "Share" },
			],
			keyColumn: 0,
			rows: [
				{ id: "Search", cells: ["Search", "0.15"] },
				{ id: "Cart", cells: ["Cart", ""] },
				{ id: "Ads", cells: ["Ads", ""] },
			],
		});
	});

	it("takes a rowKey no column shows as the id, with keyColumn -1", () => {
		const [model] = models(
			dataTable("t", [{ key: "name", label: "Name" }], [{ id: "svc-1", name: "Search" }], "id"),
		);
		expect(model.keyColumn).toBe(-1);
		expect(model.rows[0].id).toBe("svc-1");
	});

	it("falls back to the first column when rowKey is absent or names nothing", () => {
		const columns = [
			{ key: "name", label: "Name" },
			{ key: "region", label: "Region" },
		];
		const data = [{ name: "Search", region: "EU" }];
		for (const key of [undefined, "missing"]) {
			const [model] = models(dataTable("t", columns, data, key));
			expect(model.keyColumn).toBe(0);
			expect(model.rows[0].id).toBe("Search");
		}
		const [byRegion] = models(dataTable("t", columns, data, "region"));
		expect(byRegion.keyColumn).toBe(1);
		expect(byRegion.rows[0].id).toBe("EU");
	});

	it("yields no model for props not shaped as the schema says", () => {
		const bad = [
			{ columns: "nope", data: [] },
			{ columns: [], data: [] },
			{ columns: [{ key: 1, label: "A" }], data: [] },
			{ columns: [{ key: "a", label: "A" }], data: ["row"] },
			{ columns: [{ key: "a", label: "A" }], data: [{ a: true }] },
		];
		for (const props of bad)
			expect(
				models({ type: "component", id: "t", name: "DataTable", props, children: [] }),
			).toEqual([]);
	});

	it("finds tables in sections, tabs, list items and other builtins, in document order", () => {
		const tree = [
			{
				type: "section",
				id: "s",
				level: 2,
				heading: [],
				children: [
					markdownTable("markdown-table-v2-1", ["A"], [["1"]]),
					{
						type: "tabs",
						id: "tabs",
						defaultValue: "a",
						tabs: [
							{ id: "tabs>a", value: "a", label: "A", children: [] },
							{
								id: "tabs>b",
								value: "b",
								label: "B",
								children: [dataTable("hidden", [{ key: "a", label: "A" }], [])],
							},
						],
					},
					{
						type: "list",
						ordered: false,
						start: null,
						items: [{ checked: null, children: [markdownTable("markdown-table-v2-2", ["B"], [])] }],
					},
					{
						type: "component",
						id: "callout-1",
						name: "Callout",
						props: {},
						children: [markdownTable("markdown-table-v2-3", ["C"], [])],
					},
				],
			},
		];
		expect(models(...tree).map((model) => model.id)).toEqual([
			"markdown-table-v2-1",
			"hidden",
			"markdown-table-v2-2",
			"markdown-table-v2-3",
		]);
	});
});

describe("text helpers", () => {
	it("cuts a row id to 120 units, normalized and trimmed", () => {
		expect(rowKey("  a   b  ")).toBe("a b");
		expect(rowKey("x".repeat(119) + " yz")).toBe("x".repeat(119));
		expect(rowKey("x".repeat(200))).toHaveLength(120);
	});

	it("never splits a surrogate pair when it cuts", () => {
		expect(valueKey("a".repeat(499) + "😀")).toBe("a".repeat(499));
	});

	it("groups twin Markdown tables into one family, and only those", () => {
		expect(tableFamily("markdown-table-v2-abc-ambiguous-1")).toBe("markdown-table-v2-abc");
		expect(tableFamily("markdown-table-v2-abc")).toBe("markdown-table-v2-abc");
		expect(tableFamily("perf-ambiguous-1")).toBe("perf-ambiguous-1");
	});

	it("scores similarity", () => {
		expect(similarity("Search", "Search")).toBe(1000);
		expect(similarity("1234.50", "1234.5")).toBe(1000);
		expect(similarity("1e3", "1000")).toBe(1000);
		expect(similarity("Search", "search")).toBe(999);
		expect(similarity("a", "b")).toBe(0);
		expect(similarity("night", "nacht")).toBe(250);
		expect(similarity("", "x")).toBe(0);
	});

	it("never calls two numbers equal that a double cannot tell apart", () => {
		expect(similarity("9007199254740992", "9007199254740993")).toBeLessThan(1000);
		expect(similarity("0.1000000000000000055", "0.1")).toBeLessThan(1000);
		expect(similarity("123456789012345", "123456789012345.0")).toBe(1000);
		expect(similarity("-0012.50", "-12.5")).toBe(1000);
	});
});

describe("captureCell", () => {
	const [table] = models(services);

	it("stores the column, the row and three other cells of the row, skipping the key column", () => {
		expect(capture(table, 0, 4)).toEqual({
			value: "1234.5",
			cell: {
				version: 1,
				table: "markdown-table-v2-abc",
				column: { label: "Cost", index: 4 },
				row: { id: "Search", occurrence: 1, index: 0 },
				context: [
					{ column: "Requests", value: "12000" },
					{ column: "Success", value: "0.998" },
					{ column: "Mean", value: "120" },
				],
			},
		});
	});

	it("stores a header as its label, with other labels as context and no row", () => {
		expect(capture(table, null, 1)).toEqual({
			value: "Requests",
			cell: {
				version: 1,
				table: "markdown-table-v2-abc",
				column: { label: "Requests", index: 1 },
				context: [{ column: "Service" }, { column: "Success" }, { column: "Mean" }],
			},
		});
	});

	it("passes the schema", () => {
		expect(cellAnchorSchema.safeParse(capture(table, 1, 2).cell).success).toBe(true);
	});

	it("refuses an empty cell, a missing cell and an over-long table id", () => {
		const [padded] = models(markdownTable("markdown-table-v2-p", ["A", "B"], [["1"]]));
		expect(captureCell(padded, 0, 1)).toBeNull();
		expect(captureCell(padded, 3, 0)).toBeNull();
		expect(captureCell(padded, 0, 5)).toBeNull();
		const [long] = models(dataTable("t".repeat(201), [{ key: "a", label: "A" }], [{ a: "1" }]));
		expect(captureCell(long, 0, 0)).toBeNull();
	});

	it("counts the occurrence of a repeated id", () => {
		const [repeats] = models(
			markdownTable(
				"markdown-table-v2-r",
				["Region", "Q"],
				[
					["East", "1"],
					["West", "2"],
					["East", "3"],
				],
			),
		);
		expect(capture(repeats, 2, 1).cell.row).toEqual({ id: "East", occurrence: 2, index: 2 });
	});
});

describe("resolveCell: columns", () => {
	const columns = [
		{ key: "service", label: "Service" },
		{ key: "cost", label: "Monthly cost" },
		{ key: "region", label: "Region" },
	];
	const data = [
		{ service: "Search", cost: 10, region: "EU" },
		{ service: "Cart", cost: 20, region: "US" },
	];
	const [table] = models(dataTable("perf", columns, data, "service"));
	const { cell, value } = capture(table, 0, 1);

	it("C1: finds a DataTable column by key after a label change and a move", () => {
		const moved = models(
			dataTable(
				"perf",
				[columns[0], columns[2], { key: "cost", label: "Cost per month" }],
				data,
				"service",
			),
		);
		expect(resolveCell(cell, value, moved)).toEqual({
			kind: "cell",
			table: 0,
			row: 0,
			column: 2,
			changed: false,
		});
	});

	it("C2: finds it by label after a key change", () => {
		const rekeyed = models(
			dataTable(
				"perf",
				[columns[0], { key: "monthly", label: "Monthly cost" }, columns[2]],
				data.map(({ cost, ...rest }) => ({ ...rest, monthly: cost })),
				"service",
			),
		);
		expect(resolveCell(cell, value, rekeyed)).toMatchObject({
			kind: "cell",
			column: 1,
			changed: false,
		});
	});

	it("C3: falls back to the position in the same table when both changed", () => {
		const renamed = models(
			dataTable(
				"perf",
				[columns[0], { key: "spend", label: "Spend" }, columns[2]],
				data.map(({ cost, ...rest }) => ({ ...rest, spend: cost })),
				"service",
			),
		);
		expect(resolveCell(cell, value, renamed)).toMatchObject({ kind: "cell", column: 1 });
	});

	it("takes the column at the stored index among several with the same label", () => {
		const [twins] = models(
			markdownTable("markdown-table-v2-d", ["Name", "Q", "Q"], [["a", "1", "2"]]),
		);
		const second = capture(twins, 0, 2);
		expect(resolveCell(second.cell, second.value, [twins])).toMatchObject({
			column: 2,
			changed: false,
		});
		const [first] = models(
			markdownTable("markdown-table-v2-d", ["Name", "R", "Q"], [["a", "1", "2"]]),
		);
		expect(resolveCell(second.cell, second.value, [first])).toMatchObject({ column: 2 });
	});

	it("marks a renamed header changed and finds it by key", () => {
		const header = capture(table, null, 1);
		const renamed = models(
			dataTable("perf", [columns[0], { key: "cost", label: "Cost" }, columns[2]], data),
		);
		expect(resolveCell(header.cell, header.value, renamed)).toEqual({
			kind: "cell",
			table: 0,
			row: null,
			column: 1,
			changed: true,
		});
	});
});

describe("resolveCell: rows", () => {
	it("R1: finds the row by its id wherever it moved", () => {
		const [table] = models(services);
		const { cell, value } = capture(table, 0, 4);
		const reordered = models(
			markdownTable(
				"markdown-table-v2-abc",
				["Service", "Requests", "Success", "Mean", "Cost"],
				[
					["Profile", "4100", "0.99", "95", "12"],
					["New", "1", "1", "1", "1"],
					["Search", "12000", "0.998", "120", "1234.5"],
				],
			),
		);
		expect(resolveCell(cell, value, reordered)).toEqual({
			kind: "cell",
			table: 0,
			row: 2,
			column: 4,
			changed: false,
		});
	});

	it("R1: marks an edited value changed, on the same cell", () => {
		const [table] = models(services);
		const { cell, value } = capture(table, 0, 4);
		const edited = models(
			markdownTable(
				"markdown-table-v2-abc",
				["Service", "Requests", "Success", "Mean", "Cost"],
				[["Search", "12000", "0.998", "120", "999"]],
			),
		);
		expect(resolveCell(cell, value, edited)).toEqual({
			kind: "cell",
			table: 0,
			row: 0,
			column: 4,
			changed: true,
		});
	});

	it("R1 re-key guard: follows an intact row whose running number moved, when its old number names another row", () => {
		const head = ["#", "Task", "Owner", "State"];
		const [table] = models(
			markdownTable("markdown-table-v2-n", head, [
				["1", "Write", "Ana", "done"],
				["2", "Review", "Bo", "open"],
			]),
		);
		const { cell, value } = capture(table, 1, 3);
		const renumbered = models(
			markdownTable("markdown-table-v2-n", head, [
				["1", "Plan", "Cy", "todo"],
				["2", "Write", "Ana", "done"],
				["3", "Review", "Bo", "open"],
			]),
		);
		expect(resolveCell(cell, value, renumbered)).toMatchObject({
			kind: "cell",
			row: 2,
			changed: false,
		});
	});

	it("R1 repeats: compares each context entry with its own column when labels repeat", () => {
		const [table] = models(
			markdownTable(
				"markdown-table-v2-q",
				["ID", "Value", "Q", "Q", "Q"],
				[
					["East", "10", "A", "B", "B"],
					["East", "10", "B", "C", "C"],
				],
			),
		);
		const first = capture(table, 0, 1);
		expect(resolveCell(first.cell, first.value, [table])).toMatchObject({ row: 0, changed: false });
		const second = capture(table, 1, 1);
		expect(resolveCell(second.cell, second.value, [table])).toMatchObject({
			row: 1,
			changed: false,
		});
	});

	it("R1 repeats: the row whose value and context match wins; an exact tie goes to the occurrence", () => {
		const head = ["Region", "Quarter", "Sales"];
		const [table] = models(
			markdownTable("markdown-table-v2-e", head, [
				["East", "Q1", "10"],
				["East", "Q2", "20"],
			]),
		);
		const second = capture(table, 1, 2);
		const inserted = models(
			markdownTable("markdown-table-v2-e", head, [
				["East", "Q0", "5"],
				["East", "Q1", "10"],
				["East", "Q2", "20"],
			]),
		);
		expect(resolveCell(second.cell, second.value, inserted)).toMatchObject({
			row: 2,
			changed: false,
		});

		const [same] = models(
			markdownTable("markdown-table-v2-e", head, [
				["East", "Q1", "10"],
				["East", "Q1", "10"],
			]),
		);
		const twin = capture(same, 1, 2);
		expect(twin.cell.row?.occurrence).toBe(2);
		expect(resolveCell(twin.cell, twin.value, [same])).toMatchObject({ row: 1 });
	});

	describe("R2, fuzzy", () => {
		const head = ["Service", "Requests", "Success", "Cost"];
		const [table] = models(
			markdownTable("markdown-table-v2-f", head, [
				["Search API", "12000", "0.998", "1234.5"],
				["Checkout", "800", "0.95", "88"],
			]),
		);
		const { cell, value } = capture(table, 0, 3);

		it("finds the row when its id was edited a little and the rest is intact", () => {
			const edited = models(
				markdownTable("markdown-table-v2-f", head, [
					["Search APIs", "12000", "0.998", "1234.5"],
					["Checkout", "800", "0.95", "88"],
				]),
			);
			expect(similarity("Search APIs", "Search API")).toBeGreaterThanOrEqual(700);
			expect(resolveCell(cell, value, edited)).toMatchObject({
				kind: "cell",
				row: 0,
				changed: false,
			});
		});

		it("gives up on a deleted row, even when another row looks like it (at most 600)", () => {
			const lookalike = models(
				markdownTable("markdown-table-v2-f", head, [
					["Checkout", "800", "0.95", "88"],
					["Ledger", "12000", "0.998", "1234.5"],
				]),
			);
			expect(resolveCell(cell, value, lookalike)).toEqual({ kind: "table", table: 0 });
		});

		it("gives up when the id and the value both changed (at most 580)", () => {
			const both = models(
				markdownTable("markdown-table-v2-f", head, [
					["Search APIs", "12000", "0.998", "77"],
					["Checkout", "800", "0.95", "88"],
				]),
			);
			expect(resolveCell(cell, value, both)).toEqual({ kind: "table", table: 0 });
		});

		it("gives up when two rows score within the margin of each other", () => {
			const close = models(
				markdownTable("markdown-table-v2-f", head, [
					["Search APIs", "12000", "0.998", "1234.5"],
					["Search APIz", "12000", "0.998", "1234.5"],
				]),
			);
			expect(resolveCell(cell, value, close)).toEqual({ kind: "table", table: 0 });
		});
	});
});

describe("resolveCell: tables", () => {
	const head = ["Name", "Score", "Rank"];
	const twinA = markdownTable("markdown-table-v2-t-ambiguous-0", head, [["Ana", "10", "1"]]);
	const twinB = markdownTable("markdown-table-v2-t-ambiguous-1", head, [["Bo", "20", "2"]]);

	it("T1: resolves into the twin that holds the cell, even after the suffixes shift", () => {
		const [, second] = models(twinA, twinB);
		const { cell, value } = capture(second, 0, 1);
		const shifted = models(
			markdownTable("markdown-table-v2-t-ambiguous-0", head, [["Bo", "20", "2"]]),
			markdownTable("markdown-table-v2-t-ambiguous-1", head, [["Cy", "5", "3"]]),
		);
		expect(resolveCell(cell, value, shifted)).toMatchObject({
			kind: "cell",
			table: 0,
			row: 0,
			changed: false,
		});
		const alone = models(markdownTable("markdown-table-v2-t", head, [["Bo", "20", "2"]]));
		expect(resolveCell(cell, value, alone)).toMatchObject({ kind: "cell", table: 0 });
	});

	it("T1: the table alone when its cell is gone, and never another table", () => {
		const [table] = models(markdownTable("markdown-table-v2-t", head, [["Ana", "10", "1"]]));
		const { cell, value } = capture(table, 0, 1);
		const other = markdownTable("markdown-table-v2-o", head, [["Ana", "10", "1"]]);
		expect(
			resolveCell(
				cell,
				value,
				models(other, markdownTable("markdown-table-v2-t", head, [["Bo", "20", "2"]])),
			),
		).toEqual({
			kind: "table",
			table: 1,
		});
	});

	it("T2: follows a table whose id changed when exactly one table holds the row and every context label", () => {
		const [table] = models(
			markdownTable("markdown-table-v2-old", head, [
				["Ana", "10", "1"],
				["Bo", "20", "2"],
			]),
		);
		const { cell, value } = capture(table, 1, 1);
		const moved = markdownTable("markdown-table-v2-new", head, [["Bo", "20", "2"]]);
		const unrelated = markdownTable("markdown-table-v2-x", ["Other"], [["Bo"]]);
		expect(resolveCell(cell, value, models(unrelated, moved))).toMatchObject({
			kind: "cell",
			table: 1,
			row: 0,
		});
		const copy = markdownTable("markdown-table-v2-copy", head, [["Bo", "20", "2"]]);
		expect(resolveCell(cell, value, models(moved, copy))).toEqual({ kind: "none" });
		expect(resolveCell(cell, value, [])).toEqual({ kind: "none" });
	});

	it("T2: follows a repeated id to a new table id when one row of the group matches outright", () => {
		const sales = ["Region", "Quarter", "Sales"];
		const [table] = models(
			markdownTable("markdown-table-v2-old", sales, [
				["East", "Q1", "10"],
				["East", "Q2", "20"],
			]),
		);
		const { cell, value } = capture(table, 1, 2);
		const renamed = models(
			markdownTable(
				"markdown-table-v2-new",
				[...sales, "Note"],
				[
					["East", "Q1", "10", ""],
					["East", "Q2", "20", ""],
				],
			),
		);
		expect(resolveCell(cell, value, renamed)).toEqual({
			kind: "cell",
			table: 0,
			row: 1,
			column: 2,
			changed: false,
		});
		// Two rows the stored anchor cannot tell apart: no guess.
		const twins = models(
			markdownTable("markdown-table-v2-new", sales, [
				["East", "Q2", "20"],
				["East", "Q2", "20"],
			]),
		);
		expect(resolveCell(cell, value, twins)).toEqual({ kind: "none" });
	});

	it("T2: never takes a header with no stored context", () => {
		const [single] = models(markdownTable("markdown-table-v2-one", ["Only"], [["1"]]));
		const { cell, value } = capture(single, null, 0);
		expect(cell.context).toEqual([]);
		expect(
			resolveCell(cell, value, models(markdownTable("markdown-table-v2-two", ["Only"], [["1"]]))),
		).toEqual({
			kind: "none",
		});
	});

	it("never throws on a hand-written anchor that names nothing", () => {
		const cell: CellAnchor = {
			version: 1,
			table: "perf",
			column: { label: "", index: 9999 },
			row: { id: "", occurrence: 7, index: 1_000_000 },
			context: [{ column: "Nope", value: "x" }],
		};
		expect(
			resolveCell(cell, "", models(services, dataTable("perf", [{ key: "a", label: "A" }], []))),
		).toEqual({
			kind: "table",
			table: 1,
		});
	});
});
