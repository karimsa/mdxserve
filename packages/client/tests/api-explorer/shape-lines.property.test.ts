import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { shapeLines } from "../../api-explorer/shape-lines";
import { CODE_LANGUAGES } from "../../api-explorer/settings";
import type { ApiModel, Difference, Field, ShapeNode } from "../../api-explorer/model";
import { array, field, named, object, scalar } from "./photo-api";

const NAMES = ["id", "name", "size", "tags", "Content-Type", "items"];
const SHAPE_NAMES = ["Photo", "Album"];

const scalarNode = fc
	.record({
		type: fc.constantFrom(
			"string" as const,
			"integer" as const,
			"number" as const,
			"boolean" as const,
		),
		format: fc.option(fc.constantFrom("uuid", "date-time", "int32", "binary"), { nil: undefined }),
		values: fc.option(fc.array(fc.constantFrom("a", "b", 1), { minLength: 1, maxLength: 3 }), {
			nil: undefined,
		}),
	})
	.map((options) => scalar(options.type, options));

const { node } = fc.letrec<{ node: ShapeNode }>((tie) => ({
	node: fc.oneof(
		{ depthSize: "small", withCrossShrink: true },
		scalarNode,
		fc.constantFrom(...SHAPE_NAMES).map(named),
		tie("node").map(array),
		fc
			.uniqueArray(
				fc.record({
					name: fc.constantFrom(...NAMES),
					required: fc.boolean(),
					nullable: fc.boolean(),
					node: tie("node"),
					example: fc.option(fc.constantFrom("x", 3, null), { nil: undefined }),
				}),
				{ selector: (entry) => entry.name, maxLength: 4 },
			)
			.map((fields) =>
				object(
					fields.map((entry): Field =>
						field(entry.name, entry.node, {
							required: entry.required,
							nullable: entry.nullable,
							...(entry.example === undefined ? {} : { example: entry.example }),
						}),
					),
				),
			),
		fc
			.array(tie("node"), { minLength: 1, maxLength: 2 })
			.map((of) => ({ kind: "alternatives" as const, of })),
		fc.constant({ kind: "any" as const }),
	),
}));

const shapes = fc.record({
	Photo: node,
	Album: node,
}) as fc.Arbitrary<ApiModel["shapes"]>;

const AT = { operation: "GET /photos", part: "response:200" as const };

const difference: fc.Arbitrary<Difference> = fc
	.record({
		shape: fc.option(fc.constantFrom(...SHAPE_NAMES), { nil: undefined }),
		trail: fc.array(fc.constantFrom(...NAMES, "[]", "|0"), { maxLength: 3 }),
		kind: fc.constantFrom("added" as const, "removed" as const, "changed" as const),
		breaksExistingClients: fc.boolean(),
		needsNewServer: fc.boolean(),
	})
	.map((entry) => ({
		id: `${entry.shape}${entry.trail.join(".")}`,
		at: entry.shape ? { shape: entry.shape } : AT,
		trail: entry.trail,
		kind: entry.kind,
		details: ["something"],
		inlineDetails: ["something"],
		breaksExistingClients: entry.breaksExistingClients,
		needsNewServer: entry.needsNewServer,
		reaches: [AT.operation],
	}));

const input = fc.record({
	beforeRoot: node,
	afterRoot: node,
	beforeShapes: shapes,
	afterShapes: shapes,
	differences: fc.array(difference, { maxLength: 6 }),
	view: fc.constantFrom("example" as const, "code" as const),
	language: fc.constantFrom(...CODE_LANGUAGES.map((language) => language.value)),
});

describe("the Diff view's lines", () => {
	it("are Current's lines exactly, once the removed lines are left out", () => {
		fc.assert(
			fc.property(input, (generated) => {
				const common = {
					before: {
						shape: { name: "Body", root: generated.beforeRoot },
						shapes: generated.beforeShapes,
					},
					after: {
						shape: { name: "Body", root: generated.afterRoot },
						shapes: generated.afterShapes,
					},
					at: AT,
					differences: generated.differences,
					view: generated.view,
					language: generated.language,
				};
				const diff = shapeLines({ ...common, side: "diff" });
				const current = shapeLines({ ...common, side: "current" });
				expect(diff.filter((line) => line.mark !== "removed").map((line) => line.text)).toEqual(
					current.map((line) => line.text),
				);
			}),
		);
	});

	it("put a note only on a marked line", () => {
		fc.assert(
			fc.property(input, (generated) => {
				const lines = shapeLines({
					before: {
						shape: { name: "Body", root: generated.beforeRoot },
						shapes: generated.beforeShapes,
					},
					after: {
						shape: { name: "Body", root: generated.afterRoot },
						shapes: generated.afterShapes,
					},
					at: AT,
					differences: generated.differences,
					view: generated.view,
					language: generated.language,
					side: "diff",
				});
				for (const line of lines)
					if (line.details.length > 0 || line.breaksExistingClients || line.needsNewServer)
						expect(line.mark).not.toBe("same");
			}),
		);
	});

	it("leave every line unmarked when the two sides are the same and nothing differs", () => {
		fc.assert(
			fc.property(input, (generated) => {
				const side = {
					shape: { name: "Body", root: generated.afterRoot },
					shapes: generated.afterShapes,
				};
				const lines = shapeLines({
					before: side,
					after: side,
					at: AT,
					differences: [],
					view: generated.view,
					language: generated.language,
					side: "diff",
				});
				expect(lines.every((line) => line.mark === "same")).toBe(true);
			}),
		);
	});
});
