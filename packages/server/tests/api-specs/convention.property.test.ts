import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { checkConvention, type ConventionOperation } from "../../src/api-specs/convention.js";

/** The guarantees of `checkConvention` (TS14) over operations and tags drawn from small vocabularies. */

const operationArb: fc.Arbitrary<ConventionOperation> = fc
	.record({
		operationId: fc.option(fc.constantFrom("S.run", "T.run", "run", "S."), { nil: null }),
		method: fc.constantFrom("POST", "GET", "PUT"),
		tags: fc.subarray(["S", "T"]),
		declaresParameters: fc.boolean(),
		statuses: fc.subarray(["200", "201", "204", "404", "default"]),
	})
	.map((parts) => ({ ...parts, label: parts.operationId ?? `${parts.method} /x` }));

const tagArb = fc.record({
	name: fc.constantFrom("S", "T"),
	kinds: fc.subarray(["class", "trait", "struct"]),
});

/** An operation as the convention writes it. */
const conforming = (operation: ConventionOperation) =>
	operation.operationId !== null &&
	/^S\.run$|^T\.run$/.test(operation.operationId) &&
	operation.tags.includes(operation.operationId.split(".")[0]!) &&
	operation.method === "POST" &&
	!operation.declaresParameters &&
	operation.statuses.filter((status) => status.startsWith("2")).length === 1 &&
	operation.statuses.every((status) => status.startsWith("2") || status === "default");

describe("checkConvention's guarantees", () => {
	it("names exactly the operations that do not follow the convention, in order, each with a reason", () => {
		fc.assert(
			fc.property(fc.array(operationArb, { maxLength: 6 }), (operations) => {
				const report = checkConvention({ operations, tags: [] });
				expect(report.operations.map((offender) => offender.label)).toEqual(
					operations
						.filter((operation) => !conforming(operation))
						.map((operation) => operation.label),
				);
				for (const offender of report.operations)
					expect(offender.reasons.length).toBeGreaterThan(0);
			}),
		);
	});

	it("names exactly the tags with more than one kind", () => {
		fc.assert(
			fc.property(fc.array(tagArb, { maxLength: 4 }), (tags) => {
				const report = checkConvention({ operations: [], tags });
				expect(report.tags.map((tag) => tag.name)).toEqual(
					tags.filter((tag) => tag.kinds.length > 1).map((tag) => tag.name),
				);
			}),
		);
	});
});
