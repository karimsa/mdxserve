import type { Limits } from "./model.js";

/**
 * The compatibility table (`docs/designs/api-explorer.md`, ADR 0002), as data
 * and one function. A difference breaks existing clients when a row names one
 * of its changes read from the before spec to the spec (S31). It needs the
 * new server when a row names one of its changes read the other way, from
 * the spec back to the before spec (S32): the table has no second column of
 * its own, so a rule added here holds in both directions at once.
 */

/** Where a difference sits. Parameters count as the request. */
export type Context = "operation" | "request" | "response";

/** One change, read in one direction (from `before` to `after`). */
type Change =
	| "removed"
	| "required-added"
	| "becomes-required"
	| "becomes-optional"
	| "becomes-nullable"
	| "limit-tightens"
	| "value-removed"
	| "value-added"
	| "type-changes";

interface Row {
	in: Context | "anywhere";
	change: Change;
}

/**
 * The table's rows, in the design's order. Read with the specs exchanged,
 * each row gives the "Needs the new server" column: `removed` read backwards
 * is "added", `becomes-required` is "becomes optional", and so on.
 * @internal Exported for its tests.
 */
export const COMPATIBILITY_TABLE: readonly Row[] = [
	{ in: "operation", change: "removed" },
	{ in: "request", change: "removed" },
	{ in: "request", change: "required-added" },
	{ in: "request", change: "becomes-required" },
	{ in: "request", change: "limit-tightens" },
	{ in: "request", change: "value-removed" },
	{ in: "response", change: "removed" },
	{ in: "response", change: "becomes-nullable" },
	{ in: "response", change: "becomes-optional" },
	{ in: "response", change: "value-added" },
	{ in: "anywhere", change: "type-changes" },
];

/**
 * What the table looks at in one place of one spec: an operation, a field or
 * parameter, a body, or a shape's root. `type` is a signature of the node's
 * kind (`string`, `object`, `string|integer`, …), so a change to it is a type
 * change; `values` and `limits` are a scalar's, null otherwise.
 */
export interface Facet {
	required: boolean;
	nullable: boolean;
	type: string;
	values: readonly (string | number)[] | null;
	limits: Limits | null;
}

function lowerTightens(before: Limits, after: Limits, bound: "minimum" | "minLength"): boolean {
	const was = before[bound];
	const now = after[bound];
	if (now === null) return false;
	if (was === null || now > was) return true;
	return bound === "minimum" && now === was && after.exclusiveMinimum && !before.exclusiveMinimum;
}

function upperTightens(before: Limits, after: Limits, bound: "maximum" | "maxLength"): boolean {
	const was = before[bound];
	const now = after[bound];
	if (now === null) return false;
	if (was === null || now < was) return true;
	return bound === "maximum" && now === was && after.exclusiveMaximum && !before.exclusiveMaximum;
}

/**
 * Whether some limit is stricter in `after`. A pattern that appears or
 * changes counts as tighter, since whether one pattern admits less than
 * another cannot be told; so a changed pattern tightens in both directions.
 */
function limitTightens(before: Limits, after: Limits): boolean {
	return (
		lowerTightens(before, after, "minimum") ||
		upperTightens(before, after, "maximum") ||
		lowerTightens(before, after, "minLength") ||
		upperTightens(before, after, "maxLength") ||
		(after.pattern !== null && after.pattern !== before.pattern)
	);
}

/** A list of allowed values loses a value when one is gone, or when there was no list before. */
function valueRemoved(
	before: readonly (string | number)[] | null,
	after: readonly (string | number)[] | null,
): boolean {
	if (after === null) return false;
	if (before === null) return true;
	return before.some((value) => !after.includes(value));
}

/**
 * The changes from `before` to `after` the table can name. Null means the
 * place does not exist on that side. Read one way only; exchange the
 * arguments for the other.
 */
function changesBetween(before: Facet | null, after: Facet | null): Change[] {
	if (before === null && after === null) return [];
	if (after === null) return ["removed"];
	if (before === null) return after.required ? ["required-added"] : [];
	const changes: Change[] = [];
	if (before.type !== after.type) changes.push("type-changes");
	if (!before.required && after.required) changes.push("becomes-required");
	if (before.required && !after.required) changes.push("becomes-optional");
	if (!before.nullable && after.nullable) changes.push("becomes-nullable");
	if (before.type === after.type) {
		if (
			before.limits !== null &&
			after.limits !== null &&
			limitTightens(before.limits, after.limits)
		)
			changes.push("limit-tightens");
		if (valueRemoved(before.values, after.values)) changes.push("value-removed");
		if (valueRemoved(after.values, before.values)) changes.push("value-added");
	}
	return changes;
}

/** Whether a row of the table names one of `changes` in `context`. */
function named(context: Context, changes: readonly Change[]): boolean {
	return COMPATIBILITY_TABLE.some(
		(row) => (row.in === context || row.in === "anywhere") && changes.includes(row.change),
	);
}

export interface Verdict {
	breaksExistingClients: boolean;
	needsNewServer: boolean;
}

/** The compatibility notes of one place that changed from `before` to `after`, in `context`. */
export function judge(context: Context, before: Facet | null, after: Facet | null): Verdict {
	return {
		breaksExistingClients: named(context, changesBetween(before, after)),
		needsNewServer: named(context, changesBetween(after, before)),
	};
}
