import { describe, expect, it } from "vitest";
import { DocumentService } from "../../src/document/service.js";
import { rowKeyProblems } from "../../src/document/row-keys.js";
import { builtinRegistry } from "../helpers/components.js";
import { findById } from "./tree.js";

const service = new DocumentService(builtinRegistry, (relative) => relative);
const columns = [
	{ key: "service", label: "Service", type: "text" },
	{ key: "cost", label: "Cost", type: "number" },
];

function table(rowKey: string | undefined, data: object[]): string {
	return `<DataTable\n  id="perf"\n${rowKey === undefined ? "" : `  rowKey="${rowKey}"\n`}  columns={${JSON.stringify(columns)}}\n  data={${JSON.stringify(data)}}\n/>\n`;
}

describe("rowKeyProblems", () => {
	const data = [
		{ service: "Search", cost: 1 },
		{ service: "Cart", cost: 2 },
	];

	it("says nothing when rowKey names a shown column or a hidden field with distinct values", () => {
		expect(rowKeyProblems("perf", { columns, data, rowKey: "service" })).toEqual([]);
		const hidden = data.map((row, index) => ({ ...row, id: `svc-${index}` }));
		expect(rowKeyProblems("perf", { columns, data: hidden, rowKey: "id" })).toEqual([]);
	});

	it("errors on a missing rowKey and suggests a column whose values are all different", () => {
		expect(rowKeyProblems("perf", { columns, data })).toEqual([
			{
				severity: "error",
				code: "missing-row-key",
				message:
					'<DataTable id="perf"> has no rowKey, the data field whose value identifies each row. Add rowKey="service": the "service" column has a different value in every row. Readers still see the table; until then a comment on one of its cells is found by the first column\'s value.',
			},
		]);
		const repeats = [
			{ service: "Search", cost: 1 },
			{ service: "Search", cost: 2 },
		];
		expect(rowKeyProblems("perf", { columns, data: repeats })[0].message).toContain(
			'Add rowKey="cost": the "cost" column has a different value in every row.',
		);
		const none = [
			{ service: "Search", cost: 1 },
			{ service: "Search", cost: 1 },
		];
		expect(rowKeyProblems("perf", { columns, data: none })[0].message).toContain(
			'add a field such as id: "…" with a unique value to every row (no column needs to show it) and set rowKey="id".',
		);
	});

	it("warns about a rowKey that names nothing", () => {
		expect(rowKeyProblems("perf", { columns, data, rowKey: "svc" })).toEqual([
			expect.objectContaining({
				code: "invalid-row-key",
				message: expect.stringContaining(
					'rowKey="svc" on <DataTable id="perf"> names no column and no field of any row',
				),
			}),
		]);
	});

	it("names the rows with no key, missing, null or empty, the first three only", () => {
		const gaps = [{ service: "A" }, {}, { service: null }, { service: "" }, { service: "  " }];
		expect(rowKeyProblems("perf", { columns, data: gaps, rowKey: "service" })).toEqual([
			expect.objectContaining({
				severity: "error",
				code: "invalid-row-key",
				message: expect.stringContaining('but rows 2, 3, 4 and 1 more have no "service"'),
			}),
		]);
		expect(rowKeyProblems("perf", { columns, data: [{}], rowKey: "service" })[0].message).toContain(
			'but row 1 has no "service"',
		);
	});

	it("names repeated keys, as the resolver reads them", () => {
		const repeats = [
			{ service: "East", cost: 1 },
			{ service: "West", cost: 2 },
			{ service: " East ", cost: 3 },
			{ service: "West", cost: 4 },
			{ service: "West", cost: 5 },
		];
		expect(rowKeyProblems("perf", { columns, data: repeats, rowKey: "service" })).toEqual([
			expect.objectContaining({
				severity: "error",
				code: "duplicate-row-key",
				message: expect.stringContaining(
					'but rows 1 and 3 both have "East"; rows 2, 4 and 5 all have "West"',
				),
			}),
		]);
	});

	it("stays linear in the number of rows that share a key", () => {
		const many = Array.from({ length: 80_000 }, () => ({ service: "Same", cost: 1 }));
		const started = performance.now();
		const [problem] = rowKeyProblems("perf", { columns, data: many, rowKey: "service" });
		expect(problem.message).toContain('rows 1, 2, 3 and 79997 more all have "Same"');
		expect(performance.now() - started).toBeLessThan(1500);
	});

	it("says nothing for props that do not form a table", () => {
		expect(rowKeyProblems("perf", { columns: "nope", data })).toEqual([]);
	});
});

describe.each(["md", "mdx"])("DataTable row keys in a .%s document", (extension) => {
	const data = [
		{ service: "Search", cost: 1 },
		{ service: "Search", cost: 2 },
	];
	const parse = (source: string) => service.parse(source, `/docs/perf.${extension}`);

	it("reports each problem on the rowKey prop, or the table, and renders the same table", () => {
		const missing = parse(table(undefined, data));
		expect(missing.diagnostics).toEqual([
			expect.objectContaining({
				severity: "error",
				code: "missing-row-key",
				component: "DataTable",
				prop: "rowKey",
				line: 1,
			}),
		]);
		const repeated = parse(table("service", data));
		expect(repeated.diagnostics).toEqual([
			expect.objectContaining({ severity: "error", code: "duplicate-row-key", line: 3 }),
		]);
		// The tree differs only by the prop itself.
		const withKey = findById(repeated.tree, "perf") as { props: Record<string, unknown> };
		const without = findById(missing.tree, "perf") as { props: Record<string, unknown> };
		expect(withKey.props.rowKey).toBe("service");
		const { rowKey: _rowKey, ...rest } = withKey.props;
		expect(rest).toEqual(without.props);
	});

	it("refuses an empty rowKey as an invalid prop and falls back to the first column", () => {
		const { diagnostics } = parse(table("", [{ service: "Search", cost: 1 }]));
		expect(diagnostics.map((diagnostic) => diagnostic.code)).toEqual([
			"invalid-prop",
			"missing-row-key",
		]);
	});
});
