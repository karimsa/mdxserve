import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { diffModels } from "../../src/api-specs/diff.js";
import type { ApiModel, Body, Field, Operation, ShapeNode } from "../../src/api-specs/model.js";
import { field, model, operation, scalar } from "./models.js";

/**
 * The guarantees of the comparison behind `ApiSpecsService` (S26–S33), over
 * small random models drawn from one vocabulary, so two of them share
 * operations, fields and named shapes often enough to differ in every way.
 */

const SHAPE_NAMES = ["A", "B"] as const;
const FIELD_NAMES = ["a", "b", "c"] as const;
const OPERATION_KEYS = [
	["GET", "/x"],
	["POST", "/x"],
	["GET", "/y"],
] as const;

const scalarArb: fc.Arbitrary<ShapeNode> = fc
	.record({
		type: fc.constantFrom("string" as const, "integer" as const, "boolean" as const),
		values: fc.option(fc.subarray(["p", "q", "r"], { minLength: 1 }), { nil: undefined }),
		maxLength: fc.option(fc.constantFrom(10, 20), { nil: undefined }),
	})
	.map(({ type, values, maxLength }) =>
		scalar(type, {
			values: type === "string" ? values : undefined,
			limits: { maxLength: maxLength ?? null },
		}),
	);

const { node: nodeArb } = fc.letrec<{ node: ShapeNode; object: ShapeNode }>((tie) => ({
	node: fc.oneof(
		{ depthSize: "small", withCrossShrink: true },
		scalarArb,
		fc.constantFrom<ShapeNode>(...SHAPE_NAMES.map((name) => ({ kind: "named" as const, name }))),
		tie("object"),
		tie("node").map((items): ShapeNode => ({ kind: "array", items })),
	),
	object: fc
		.uniqueArray(
			fc.record({
				name: fc.constantFrom(...FIELD_NAMES),
				required: fc.boolean(),
				nullable: fc.boolean(),
				node: tie("node"),
			}),
			{ selector: (entry) => entry.name, maxLength: 3 },
		)
		.map((entries): ShapeNode => ({
			kind: "object",
			fields: entries.map((entry): Field => field(entry.name, entry.node, entry)),
		})),
}));

const bodyArb: fc.Arbitrary<Body | null> = fc.option(
	nodeArb.map((root) => ({ mediaType: "application/json", shape: { name: "Body", root } })),
	{ nil: null },
);

const operationArb = (method: string, path: string): fc.Arbitrary<Operation> =>
	fc
		.record({
			summary: fc.option(fc.constantFrom("One", "Two"), { nil: null }),
			deprecated: fc.boolean(),
			parameters: fc.option(
				fc
					.uniqueArray(
						fc.record({
							name: fc.constantFrom(...FIELD_NAMES),
							required: fc.boolean(),
							node: scalarArb,
						}),
						{ selector: (entry) => entry.name, maxLength: 3 },
					)
					.map((entries) => ({
						name: "Params",
						root: {
							kind: "object" as const,
							fields: entries.map((entry) =>
								field(entry.name, entry.node, { ...entry, place: "query" }),
							),
						},
					})),
				{ nil: null },
			),
			request: bodyArb,
			responses: fc
				.subarray(["200", "404"])
				.chain((statuses) =>
					fc.tuple(
						...statuses.map((status) =>
							bodyArb.map((body) => ({ status, description: null, body })),
						),
					),
				),
		})
		.map((parts) => operation(method, path, parts));

const modelArb: fc.Arbitrary<ApiModel> = fc
	.record({
		operations: fc
			.subarray([...OPERATION_KEYS])
			.chain((keys) => fc.tuple(...keys.map(([method, path]) => operationArb(method, path)))),
		shapes: fc.record(
			Object.fromEntries(SHAPE_NAMES.map((name) => [name, nodeArb])) as Record<
				(typeof SHAPE_NAMES)[number],
				fc.Arbitrary<ShapeNode>
			>,
		),
	})
	.map(({ operations, shapes }) => model(operations, shapes));

/** The operations that use shape `name`, transitively, worked out apart from `diff.ts`. */
function users(source: ApiModel, name: string): Set<string> {
	const found = new Set<string>();
	const reaches = (node: ShapeNode | undefined, seen: Set<string>): boolean => {
		if (!node) return false;
		switch (node.kind) {
			case "named":
				if (node.name === name) return true;
				if (seen.has(node.name)) return false;
				seen.add(node.name);
				return reaches(source.shapes[node.name], seen);
			case "object":
				return node.fields.some((entry) => reaches(entry.node, seen));
			case "array":
				return reaches(node.items, seen);
			case "alternatives":
				return node.of.some((member) => reaches(member, seen));
			default:
				return false;
		}
	};
	for (const entry of source.operations) {
		const roots = [
			entry.parameters?.root,
			entry.request?.shape.root,
			...entry.responses.map((response) => response.body?.shape.root),
		];
		if (roots.some((root) => reaches(root, new Set()))) found.add(entry.key);
	}
	return found;
}

const opposite = { added: "removed", removed: "added", changed: "changed" } as const;

describe("diffModels", () => {
	it("finds no difference between a model and itself", () => {
		fc.assert(
			fc.property(modelArb, (subject) => {
				const { differences, operations } = diffModels(subject, structuredClone(subject));
				expect(differences).toEqual([]);
				for (const verdict of operations)
					expect(verdict).toMatchObject({
						status: "same",
						breaksExistingClients: false,
						needsNewServer: false,
					});
			}),
		);
	});

	it("exchanges added with removed and the two notes when the specs are exchanged", () => {
		fc.assert(
			fc.property(modelArb, modelArb, (before, after) => {
				const forward = diffModels(before, after);
				const backward = new Map(
					diffModels(after, before).differences.map((entry) => [entry.id, entry]),
				);
				expect(new Set(forward.differences.map((entry) => entry.id))).toEqual(
					new Set(backward.keys()),
				);
				for (const difference of forward.differences) {
					const reverse = backward.get(difference.id);
					expect(reverse?.kind).toBe(opposite[difference.kind]);
					expect(reverse?.breaksExistingClients).toBe(difference.needsNewServer);
					expect(reverse?.needsNewServer).toBe(difference.breaksExistingClients);
					expect(new Set(reverse?.reaches)).toEqual(new Set(difference.reaches));
				}
				const reverseVerdicts = new Map(
					diffModels(after, before).operations.map((verdict) => [verdict.operation, verdict]),
				);
				for (const verdict of forward.operations) {
					const reverse = reverseVerdicts.get(verdict.operation);
					expect(reverse?.status).toBe(
						verdict.status === "same" ? "same" : opposite[verdict.status],
					);
					expect(reverse?.breaksExistingClients).toBe(verdict.needsNewServer);
					expect(reverse?.needsNewServer).toBe(verdict.breaksExistingClients);
				}
			}),
		);
	});

	it("counts every operation once, as added, removed, changed or the same (S28)", () => {
		fc.assert(
			fc.property(modelArb, modelArb, (before, after) => {
				const { operations } = diffModels(before, after);
				const keys = new Set([...before.operations, ...after.operations].map((entry) => entry.key));
				expect(operations.map((verdict) => verdict.operation).sort()).toEqual([...keys].sort());
				const inBefore = new Set(before.operations.map((entry) => entry.key));
				const inAfter = new Set(after.operations.map((entry) => entry.key));
				for (const verdict of operations) {
					if (!inBefore.has(verdict.operation)) expect(verdict.status).toBe("added");
					else if (!inAfter.has(verdict.operation)) expect(verdict.status).toBe("removed");
					else expect(["changed", "same"]).toContain(verdict.status);
				}
			}),
		);
	});

	it("makes a named shape's difference reach exactly the operations that use it, and mark them changed (S33)", () => {
		fc.assert(
			fc.property(modelArb, modelArb, (before, after) => {
				const { differences, operations } = diffModels(before, after);
				const status = new Map(operations.map((verdict) => [verdict.operation, verdict.status]));
				for (const difference of differences) {
					if (!("shape" in difference.at)) {
						expect(difference.reaches).toEqual([difference.at.operation]);
						continue;
					}
					const name = difference.at.shape;
					const expected = new Set([...users(before, name), ...users(after, name)]);
					expect(new Set(difference.reaches)).toEqual(expected);
					for (const key of difference.reaches) expect(status.get(key)).not.toBe("same");
				}
			}),
		);
	});

	it("marks an operation changed exactly when a difference reaches it", () => {
		fc.assert(
			fc.property(modelArb, modelArb, (before, after) => {
				const { differences, operations } = diffModels(before, after);
				const reached = new Set(differences.flatMap((difference) => difference.reaches));
				for (const verdict of operations)
					if (verdict.status === "same" || verdict.status === "changed")
						expect(verdict.status === "changed").toBe(reached.has(verdict.operation));
			}),
		);
	});

	it("lets a declared type no operation uses differ without reaching or changing any operation (TS25)", () => {
		const withUnused = (source: ApiModel, node: ShapeNode): ApiModel => ({
			...source,
			shapes: { ...source.shapes, Unused: node },
			types: [{ name: "Unused", description: null }],
		});
		fc.assert(
			fc.property(modelArb, modelArb, nodeArb, nodeArb, (before, after, old, now) => {
				const plain = diffModels(before, after);
				const declared = diffModels(withUnused(before, old), withUnused(after, now));
				expect(declared.operations).toEqual(plain.operations);
				for (const difference of declared.differences)
					if ("shape" in difference.at && difference.at.shape === "Unused")
						expect(difference.reaches).toEqual([]);
			}),
		);
	});

	it("gives every difference a distinct id", () => {
		fc.assert(
			fc.property(modelArb, modelArb, (before, after) => {
				const ids = diffModels(before, after).differences.map((difference) => difference.id);
				expect(new Set(ids).size).toBe(ids.length);
			}),
		);
	});
});
