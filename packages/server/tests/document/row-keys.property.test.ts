import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { tableModelsOf } from "@mdxserve/shared/cell-anchor";
import { rowKeyProblems } from "../../src/document/row-keys.js";

const columns = [
	{ key: "name", label: "Name", type: "text" },
	{ key: "size", label: "Size", type: "number" },
];
const value = fc.oneof(fc.constantFrom("a", "b", " a", "", null), fc.integer({ min: 0, max: 3 }));
const data = fc.array(fc.record({ name: value, size: value }, { requiredKeys: [] }), {
	maxLength: 8,
});

describe("rowKeyProblems properties", () => {
	it("reports empty and repeated keys exactly where the resolver's rows have them", () => {
		fc.assert(
			fc.property(data, fc.constantFrom("name", "size"), (rows, rowKey) => {
				const props = { columns, data: rows, rowKey };
				const node = { type: "component", id: "t", name: "DataTable", props, children: [] };
				const [model] = tableModelsOf({ children: [node] });
				const ids = model.rows.map((row) => row.id);
				const codes = rowKeyProblems("t", props).map((problem) => problem.code);
				expect(codes.includes("invalid-row-key")).toBe(ids.includes(""));
				const filled = ids.filter((id) => id !== "");
				expect(codes.includes("duplicate-row-key")).toBe(new Set(filled).size < filled.length);
				expect(codes).not.toContain("missing-row-key");
			}),
		);
	});

	it("reports a missing rowKey, and only that, whatever the rows", () => {
		fc.assert(
			fc.property(data, (rows) => {
				expect(rowKeyProblems("t", { columns, data: rows }).map((problem) => problem.code)).toEqual(
					["missing-row-key"],
				);
			}),
		);
	});
});
