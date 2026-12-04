import { judge, type Context, type Facet, type Verdict } from "./compatibility.js";
import type {
	ApiModel,
	Body,
	DescriptionNodes,
	Difference,
	Field,
	Limits,
	Operation,
	OperationPart,
	OperationVerdict,
	ShapeNode,
} from "./model.js";

/**
 * Two models to the list of differences and a verdict per operation (S26–S33).
 * Reads only the neutral model, never a spec's own structure, so it serves
 * every format. Pure.
 *
 * Operations are matched by key (method and path, S27) and each part's shape
 * field by field. A named shape present in both models is compared once, as
 * itself (`at: { shape }`), and its differences reach every operation that
 * uses it (S33); inside an operation's part a reference to that same name is
 * not looked into again. Example values are never compared (S30).
 */

export interface DiffResult {
	differences: Difference[];
	operations: OperationVerdict[];
}

type At = Difference["at"];

/** One place that differs, before its compatibility notes and reach are known. */
interface Found {
	at: At;
	trail: string[];
	kind: Difference["kind"];
	details: string[];
	/** The one of `details` that names the two types, when the type or nullability changed. */
	typeDetail?: string;
	/** Null on a side where the place does not exist, or for a difference the table never names. */
	before: Facet | null;
	after: Facet | null;
	/** Whether the table looks at it at all: a description or a response status added does not reach it. */
	judged: boolean;
}

/** One side of a place being compared: a node, and the field that holds it when there is one. */
interface Slot {
	node: ShapeNode;
	field: Field | null;
	/** For a slot with no field (a body, a shape's root): whether its presence is required. */
	required: boolean;
}

const EMPTY_OBJECT: ShapeNode = { kind: "object", fields: [] };
const OPERATION_FACET: Facet = {
	required: false,
	nullable: false,
	type: "operation",
	values: null,
	limits: null,
};
const MAX_DEPTH = 64;

function contextOf(part: OperationPart): Context {
	if (part === "operation") return "operation";
	return part.startsWith("response:") ? "response" : "request";
}

/** A named node's shape, followed through aliases; `any` for a broken or circular chain. */
function resolve(node: ShapeNode, model: ApiModel): ShapeNode {
	let current = node;
	for (let hops = 0; current.kind === "named" && hops < MAX_DEPTH; hops++)
		current = model.shapes[current.name] ?? { kind: "any" };
	return current.kind === "named" ? { kind: "any" } : current;
}

/** What a type change compares: the node's kind, a scalar's type, the alternatives' kinds. */
function signature(node: ShapeNode, model: ApiModel, depth = 0): string {
	const resolved = resolve(node, model);
	switch (resolved.kind) {
		case "scalar":
			return resolved.type;
		case "alternatives":
			if (depth > MAX_DEPTH) return "alternatives";
			return [...new Set(resolved.of.map((member) => signature(member, model, depth + 1)))]
				.sort()
				.join("|");
		default:
			return resolved.kind;
	}
}

/** How a type reads in a detail: `string`, `Photo[]`, `string | null`. */
function typeLabel(node: ShapeNode, nullable: boolean, depth = 0): string {
	let label: string;
	switch (node.kind) {
		case "named":
			label = node.name;
			break;
		case "scalar":
			label = node.type;
			break;
		case "array":
			label = depth > MAX_DEPTH ? "array" : `${wrap(typeLabel(node.items, false, depth + 1))}[]`;
			break;
		case "alternatives":
			label =
				depth > MAX_DEPTH
					? "alternatives"
					: node.of.map((member) => typeLabel(member, false, depth + 1)).join(" | ");
			break;
		default:
			label = node.kind;
	}
	return nullable ? `${label} | null` : label;
}

function wrap(label: string): string {
	return label.includes(" ") ? `(${label})` : label;
}

function facetOf(slot: Slot, model: ApiModel): Facet {
	const resolved = resolve(slot.node, model);
	return {
		required: slot.field?.required ?? slot.required,
		nullable: slot.field?.nullable ?? false,
		type: signature(slot.node, model),
		values: resolved.kind === "scalar" ? resolved.values : null,
		limits: resolved.kind === "scalar" ? resolved.limits : null,
	};
}

function shown(value: unknown): string {
	return value === undefined ? "none" : JSON.stringify(value);
}

/** Descriptions compared without their node ids, which count descriptions and so move when one is added. */
function sameDescription(left: DescriptionNodes | null, right: DescriptionNodes | null): boolean {
	const withoutIds = (nodes: DescriptionNodes | null) =>
		JSON.stringify(nodes, (key, value: unknown) => (key === "id" ? undefined : value));
	return withoutIds(left) === withoutIds(right);
}

function limitDetails(before: Limits, after: Limits): string[] {
	const details: string[] = [];
	const bound = (value: number | null, exclusive: boolean, low: boolean) =>
		value === null ? "none" : `${low ? (exclusive ? ">" : "≥") : exclusive ? "<" : "≤"} ${value}`;
	if (before.minimum !== after.minimum || before.exclusiveMinimum !== after.exclusiveMinimum)
		details.push(
			`${bound(before.minimum, before.exclusiveMinimum, true)} → ${bound(after.minimum, after.exclusiveMinimum, true)}`,
		);
	if (before.maximum !== after.maximum || before.exclusiveMaximum !== after.exclusiveMaximum)
		details.push(
			`${bound(before.maximum, before.exclusiveMaximum, false)} → ${bound(after.maximum, after.exclusiveMaximum, false)}`,
		);
	if (before.minLength !== after.minLength)
		details.push(
			`length ${bound(before.minLength, false, true)} → ${bound(after.minLength, false, true)}`,
		);
	if (before.maxLength !== after.maxLength)
		details.push(
			`length ${bound(before.maxLength, false, false)} → ${bound(after.maxLength, false, false)}`,
		);
	if (before.pattern !== after.pattern)
		details.push(`pattern ${before.pattern ?? "none"} → ${after.pattern ?? "none"}`);
	return details;
}

function valueDetails(
	before: readonly (string | number)[] | null,
	after: readonly (string | number)[] | null,
): string[] {
	const list = (values: readonly (string | number)[]) =>
		values.map((value) => JSON.stringify(value)).join(", ");
	if (before === null && after === null) return [];
	if (before === null) return [`now limited to ${list(after ?? [])}`];
	if (after === null) return [`no longer limited to ${list(before)}`];
	const details: string[] = [];
	const added = after.filter((value) => !before.includes(value));
	const removed = before.filter((value) => !after.includes(value));
	if (added.length > 0) details.push(`allows ${list(added)}`);
	if (removed.length > 0) details.push(`no longer allows ${list(removed)}`);
	return details;
}

/** Walks two models together and records each place that differs. */
class Walker {
	readonly found: Found[] = [];

	constructor(
		private readonly before: ApiModel,
		private readonly after: ApiModel,
	) {}

	private record(found: Found): void {
		this.found.push(found);
	}

	/** The description of a place that exists on one side only. */
	private presence(slot: Slot): string[] {
		const nullable = slot.field?.nullable ?? false;
		const required = slot.field?.required ?? slot.required;
		return [`${typeLabel(slot.node, nullable)}, ${required ? "required" : "optional"}`];
	}

	/**
	 * Compare one place. `extra` are details of the place found by the caller
	 * (a media type, a response description), so one place is one difference.
	 * `seen` holds the pairs of differently named shapes being looked into, so a
	 * recursive pair ends.
	 */
	compare(
		at: At,
		trail: string[],
		before: Slot | null,
		after: Slot | null,
		extra: string[] = [],
		seen: ReadonlySet<string> = new Set(),
	): void {
		if (before === null && after === null) {
			if (extra.length > 0)
				this.record({
					at,
					trail,
					kind: "changed",
					details: extra,
					before: null,
					after: null,
					judged: false,
				});
			return;
		}
		if (before === null || after === null) {
			const present = (after ?? before) as Slot;
			this.record({
				at,
				trail,
				kind: after === null ? "removed" : "added",
				details: [...extra, ...this.presence(present)],
				before: before && facetOf(before, this.before),
				after: after && facetOf(after, this.after),
				judged: true,
			});
			return;
		}

		// The same named shape on both sides is compared once, as itself (`shape`): here only
		// what the field holding it says (required, nullable, its description) can differ.
		const sameNamed =
			before.node.kind === "named" &&
			after.node.kind === "named" &&
			before.node.name === after.node.name &&
			this.before.shapes[before.node.name] !== undefined &&
			this.after.shapes[after.node.name] !== undefined;
		const beforeFacet = facetOf(before, this.before);
		const afterFacet = facetOf(after, this.after);
		if (sameNamed) {
			afterFacet.type = beforeFacet.type;
			beforeFacet.values = afterFacet.values = null;
			beforeFacet.limits = afterFacet.limits = null;
		}
		const details = [...extra];
		const typeChanged = beforeFacet.type !== afterFacet.type;
		const typeDetail =
			typeChanged || beforeFacet.nullable !== afterFacet.nullable
				? `${typeLabel(before.node, beforeFacet.nullable)} → ${typeLabel(after.node, afterFacet.nullable)}`
				: undefined;
		if (typeDetail) details.push(typeDetail);
		if (beforeFacet.required !== afterFacet.required)
			details.push(afterFacet.required ? "now required" : "no longer required");
		const beforeNode = resolve(before.node, this.before);
		const afterNode = resolve(after.node, this.after);
		if (!typeChanged && !sameNamed) {
			details.push(...this.nameDetails(before.node, after.node));
			if (beforeNode.kind === "scalar" && afterNode.kind === "scalar") {
				if (beforeNode.format !== afterNode.format)
					details.push(`format ${beforeNode.format ?? "none"} → ${afterNode.format ?? "none"}`);
				details.push(...valueDetails(beforeNode.values, afterNode.values));
				details.push(...limitDetails(beforeNode.limits, afterNode.limits));
			}
		}
		if (before.field && after.field) details.push(...fieldDetails(before.field, after.field));
		if (details.length > 0)
			this.record({
				at,
				trail,
				kind: "changed",
				details,
				typeDetail,
				before: beforeFacet,
				after: afterFacet,
				judged: true,
			});
		if (typeChanged || sameNamed) return;

		let nextSeen = seen;
		if (before.node.kind === "named" || after.node.kind === "named") {
			const pair = `${before.node.kind === "named" ? before.node.name : ""}\u0000${after.node.kind === "named" ? after.node.name : ""}`;
			if (seen.has(pair) || seen.size > MAX_DEPTH) return;
			nextSeen = new Set([...seen, pair]);
		}
		this.children(at, trail, beforeNode, afterNode, nextSeen);
	}

	private nameDetails(before: ShapeNode, after: ShapeNode): string[] {
		const beforeName = before.kind === "named" ? before.name : null;
		const afterName = after.kind === "named" ? after.name : null;
		if (beforeName === afterName) return [];
		if (beforeName === null) return [`now the named shape ${afterName}`];
		if (afterName === null) return [`no longer the named shape ${beforeName}`];
		return [`${beforeName} → ${afterName}`];
	}

	private children(
		at: At,
		trail: string[],
		before: ShapeNode,
		after: ShapeNode,
		seen: ReadonlySet<string>,
	): void {
		if (before.kind === "object" && after.kind === "object") {
			const keyOf = fieldKeys(before.fields, after.fields);
			const beforeFields = new Map(before.fields.map((field) => [keyOf(field), field]));
			const afterKeys = new Set(after.fields.map(keyOf));
			const slot = (field: Field | undefined): Slot | null =>
				field ? { node: field.node, field, required: field.required } : null;
			for (const field of after.fields)
				this.compare(
					at,
					[...trail, field.name],
					slot(beforeFields.get(keyOf(field))),
					slot(field),
					[],
					seen,
				);
			for (const field of before.fields)
				if (!afterKeys.has(keyOf(field)))
					this.compare(at, [...trail, field.name], slot(field), null, [], seen);
			return;
		}
		if (before.kind === "array" && after.kind === "array") {
			this.compare(
				at,
				[...trail, "[]"],
				{ node: before.items, field: null, required: true },
				{ node: after.items, field: null, required: true },
				[],
				seen,
			);
			return;
		}
		if (before.kind === "alternatives" && after.kind === "alternatives") {
			const length = Math.max(before.of.length, after.of.length);
			for (let index = 0; index < length; index++) {
				const beforeMember = before.of[index];
				const afterMember = after.of[index];
				this.compare(
					at,
					[...trail, `|${index}`],
					beforeMember ? { node: beforeMember, field: null, required: true } : null,
					afterMember ? { node: afterMember, field: null, required: true } : null,
					[],
					seen,
				);
			}
		}
	}

	private body(
		at: At,
		before: Body | null,
		after: Body | null,
		required: boolean,
		extra: string[],
	): void {
		const slot = (body: Body | null): Slot | null =>
			body ? { node: body.shape.root, field: null, required } : null;
		const details = [...extra];
		if (before && after && before.mediaType !== after.mediaType)
			details.push(`media type ${before.mediaType} → ${after.mediaType}`);
		this.compare(at, [], slot(before), slot(after), details);
	}

	operation(before: Operation | null, after: Operation | null): void {
		const key = (after ?? before)?.key ?? "";
		const at = (part: OperationPart): At => ({ operation: key, part });
		if (before === null || after === null) {
			this.record({
				at: at("operation"),
				trail: [],
				kind: after === null ? "removed" : "added",
				details: [after === null ? "operation removed" : "operation added"],
				before: before && OPERATION_FACET,
				after: after && OPERATION_FACET,
				judged: true,
			});
			return;
		}

		const details: string[] = [];
		if (before.summary !== after.summary) details.push("summary changed");
		if (!sameDescription(before.description, after.description))
			details.push("description changed");
		if (before.deprecated !== after.deprecated)
			details.push(after.deprecated ? "deprecated" : "no longer deprecated");
		const tagsBefore = before.tags.join("\u0000");
		if (tagsBefore !== after.tags.join("\u0000"))
			details.push(`tags ${before.tags.join(", ") || "none"} → ${after.tags.join(", ") || "none"}`);
		if (details.length > 0)
			this.record({
				at: at("operation"),
				trail: [],
				kind: "changed",
				details,
				before: OPERATION_FACET,
				after: OPERATION_FACET,
				judged: true,
			});

		this.compare(
			at("parameters"),
			[],
			{ node: before.parameters?.root ?? EMPTY_OBJECT, field: null, required: true },
			{ node: after.parameters?.root ?? EMPTY_OBJECT, field: null, required: true },
		);
		// A request body is optional unless the spec says otherwise, and the model does not say.
		this.body(at("request"), before.request, after.request, false, []);

		const beforeResponses = new Map(
			before.responses.map((response) => [response.status, response]),
		);
		const afterStatuses = new Set(after.responses.map((response) => response.status));
		for (const response of after.responses) {
			const old = beforeResponses.get(response.status);
			const part = `response:${response.status}` as const;
			if (!old) {
				// A response status added or removed has no compatibility note (the table names none).
				this.record({
					at: at(part),
					trail: [],
					kind: "added",
					details: ["response added"],
					before: null,
					after: null,
					judged: false,
				});
				continue;
			}
			const extra = sameDescription(old.description, response.description)
				? []
				: ["description changed"];
			this.body(at(part), old.body, response.body, true, extra);
		}
		for (const response of before.responses)
			if (!afterStatuses.has(response.status))
				this.record({
					at: at(`response:${response.status}`),
					trail: [],
					kind: "removed",
					details: ["response removed"],
					before: null,
					after: null,
					judged: false,
				});
	}

	shape(name: string): void {
		const before = this.before.shapes[name];
		const after = this.after.shapes[name];
		if (before === undefined || after === undefined) return;
		this.compare(
			{ shape: name },
			[],
			{ node: before, field: null, required: true },
			{ node: after, field: null, required: true },
		);
	}
}

/**
 * What two objects' fields are matched by: the name, so a parameter that moves
 * from one place to another is one changed field. Parameters of one name in
 * two places (a `version` header and a `version` query parameter) are matched
 * by name and place, or each would be compared with the other's.
 */
function fieldKeys(before: Field[], after: Field[]): (field: Field) => string {
	const repeated = new Set<string>();
	for (const fields of [before, after]) {
		const names = new Set<string>();
		for (const field of fields) {
			if (names.has(field.name)) repeated.add(field.name);
			names.add(field.name);
		}
	}
	return (field) =>
		repeated.has(field.name) ? `${field.name}\u0000${field.place ?? ""}` : field.name;
}

function fieldDetails(before: Field, after: Field): string[] {
	const details: string[] = [];
	if (before.deprecated !== after.deprecated)
		details.push(after.deprecated ? "deprecated" : "no longer deprecated");
	if (!sameDescription(before.description, after.description)) details.push("description changed");
	if (JSON.stringify(before.defaultValue) !== JSON.stringify(after.defaultValue))
		details.push(`default ${shown(before.defaultValue)} → ${shown(after.defaultValue)}`);
	if (before.place !== after.place)
		details.push(`in ${before.place ?? "body"} → ${after.place ?? "body"}`);
	return details;
}

/** Each named shape an operation uses, transitively, with the contexts it is used in. */
function usesOf(model: ApiModel): Map<string, Map<string, Set<Context>>> {
	const uses = new Map<string, Map<string, Set<Context>>>();
	const record = (shape: string, operation: string, context: Context) => {
		let byOperation = uses.get(shape);
		if (!byOperation) uses.set(shape, (byOperation = new Map()));
		let contexts = byOperation.get(operation);
		if (!contexts) byOperation.set(operation, (contexts = new Set()));
		contexts.add(context);
	};
	for (const operation of model.operations) {
		const parts: [ShapeNode | undefined, Context][] = [
			[operation.parameters?.root, "request"],
			[operation.request?.shape.root, "request"],
			...operation.responses.map((response): [ShapeNode | undefined, Context] => [
				response.body?.shape.root,
				"response",
			]),
		];
		for (const [root, context] of parts) {
			if (!root) continue;
			const seen = new Set<string>();
			const stack: ShapeNode[] = [root];
			while (stack.length > 0) {
				const node = stack.pop() as ShapeNode;
				switch (node.kind) {
					case "named":
						if (seen.has(node.name)) break;
						seen.add(node.name);
						record(node.name, operation.key, context);
						if (model.shapes[node.name]) stack.push(model.shapes[node.name]);
						break;
					case "object":
						stack.push(...node.fields.map((field) => field.node));
						break;
					case "array":
						stack.push(node.items);
						break;
					case "alternatives":
						stack.push(...node.of);
						break;
					default:
						break;
				}
			}
		}
	}
	return uses;
}

function either(left: Verdict, right: Verdict): Verdict {
	return {
		breaksExistingClients: left.breaksExistingClients || right.breaksExistingClients,
		needsNewServer: left.needsNewServer || right.needsNewServer,
	};
}

const NO_NOTE: Verdict = { breaksExistingClients: false, needsNewServer: false };

function verdictIn(found: Found, contexts: Iterable<Context>): Verdict {
	if (!found.judged) return NO_NOTE;
	let verdict = NO_NOTE;
	for (const context of contexts)
		verdict = either(verdict, judge(context, found.before, found.after));
	return verdict;
}

function idOf(at: At, trail: string[]): string {
	const where = "shape" in at ? `shape ${at.shape}` : `${at.operation} ${at.part}`;
	return trail.length === 0 ? where : `${where} ${trail.join(".")}`;
}

/** The differences from `before` to `after` and a verdict per operation. */
export function diffModels(before: ApiModel, after: ApiModel): DiffResult {
	const walker = new Walker(before, after);
	const beforeOperations = new Map(
		before.operations.map((operation) => [operation.key, operation]),
	);
	const afterKeys = new Set(after.operations.map((operation) => operation.key));
	const order = [
		...after.operations.map((operation) => operation.key),
		...before.operations
			.filter((operation) => !afterKeys.has(operation.key))
			.map((operation) => operation.key),
	];
	for (const operation of after.operations)
		walker.operation(beforeOperations.get(operation.key) ?? null, operation);
	for (const operation of before.operations)
		if (!afterKeys.has(operation.key)) walker.operation(operation, null);
	for (const name of Object.keys(after.shapes)) walker.shape(name);

	// Each shape's uses in both models: an operation reaches it if it uses it on either side.
	const uses = new Map<string, Map<string, Set<Context>>>();
	for (const side of [usesOf(before), usesOf(after)])
		for (const [shape, byOperation] of side) {
			let merged = uses.get(shape);
			if (!merged) uses.set(shape, (merged = new Map()));
			for (const [operation, contexts] of byOperation) {
				const into = merged.get(operation) ?? new Set<Context>();
				for (const context of contexts) into.add(context);
				merged.set(operation, into);
			}
		}

	const rank = new Map(order.map((key, index) => [key, index]));
	const verdicts = new Map<string, Verdict & { changed: boolean }>(
		order.map((key) => [key, { ...NO_NOTE, changed: false }]),
	);
	const reach = (operation: string, verdict: Verdict) => {
		const current = verdicts.get(operation);
		if (current) verdicts.set(operation, { ...either(current, verdict), changed: true });
	};

	const differences: Difference[] = walker.found.map((found) => {
		let verdict: Verdict;
		let reaches: string[];
		if ("shape" in found.at) {
			const byOperation = uses.get(found.at.shape) ?? new Map<string, Set<Context>>();
			reaches = [...byOperation.keys()].sort(
				(left, right) => (rank.get(left) ?? 0) - (rank.get(right) ?? 0),
			);
			verdict = verdictIn(
				found,
				new Set([...byOperation.values()].flatMap((contexts) => [...contexts])),
			);
			for (const [operation, contexts] of byOperation) reach(operation, verdictIn(found, contexts));
		} else {
			reaches = [found.at.operation];
			verdict = verdictIn(found, [contextOf(found.at.part)]);
			reach(found.at.operation, verdict);
		}
		return {
			id: idOf(found.at, found.trail),
			at: found.at,
			trail: found.trail,
			kind: found.kind,
			details: found.details,
			// Beside a line of a diff the two types are already in view, so the note only says
			// that they differ.
			inlineDetails: found.details.map((detail) =>
				detail === found.typeDetail ? "data type changed" : detail,
			),
			...verdict,
			reaches,
		};
	});

	const operations: OperationVerdict[] = order.map((key) => {
		const verdict = verdicts.get(key) ?? { ...NO_NOTE, changed: false };
		const inBefore = beforeOperations.has(key);
		const inAfter = afterKeys.has(key);
		// An added or removed operation is counted as that alone (S28); its verdict is the operation row's.
		if (!inBefore)
			return { operation: key, status: "added", ...judge("operation", null, OPERATION_FACET) };
		if (!inAfter)
			return { operation: key, status: "removed", ...judge("operation", OPERATION_FACET, null) };
		return {
			operation: key,
			status: verdict.changed ? "changed" : "same",
			breaksExistingClients: verdict.breaksExistingClients,
			needsNewServer: verdict.needsNewServer,
		};
	});

	return { differences, operations };
}
