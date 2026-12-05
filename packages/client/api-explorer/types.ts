import { pascalCase } from "./codegen/declarations";
import type { LineMark } from "./lines";
import type { ApiModel, DescriptionNodes, Difference, OperationPart, ShapeNode } from "./model";

/** One row of the Types section: a type the spec or the before spec declares (TS25). */
export interface TypeRow {
	name: string;
	/** The spec's shape; null for a type only the before spec declares. */
	current: ShapeNode | null;
	/** The before spec's shape; null without a before spec or when it does not declare the type. */
	previous: ShapeNode | null;
	/** The schema's own description: the spec's, or the before spec's for a type only it declares. */
	description: DescriptionNodes | null;
	/** What the row says beside the name: "3 fields", "4 values", "string · uuid". */
	summary: string;
	/** Added or removed when one spec alone declares it, changed when a difference sits in it (TS27). */
	mark: LineMark;
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** A type's shape in a few words. */
function summaryOf(node: ShapeNode): string {
	switch (node.kind) {
		case "object":
			return plural(node.fields.length, "field");
		case "scalar":
			if (node.values) return plural(node.values.length, "value");
			return node.format ? `${node.type} · ${node.format}` : node.type;
		case "array":
			return node.items.kind === "named" ? `${node.items.name}[]` : "array";
		case "alternatives":
			return `one of ${node.of.length}`;
		case "named":
			return node.name;
		case "any":
			return "any";
	}
}

/**
 * The Types section's rows (TS25): the types the spec declares, in its order, then those only
 * the before spec declares. Without a before spec every row is `same`. A row is `changed` when a
 * difference sits in the type itself (`at: { shape }`); a change in another type it uses marks
 * that type, not this one.
 */
export function typeRows(
	spec: ApiModel,
	before: ApiModel | null,
	differences: readonly Difference[],
): TypeRow[] {
	const declaredBefore = new Map((before?.types ?? []).map((type) => [type.name, type]));
	const inSpec = new Set(spec.types.map((type) => type.name));
	const changed = new Set(
		differences.flatMap((difference) => ("shape" in difference.at ? [difference.at.shape] : [])),
	);
	const rows: TypeRow[] = spec.types.map((type) => {
		const current = spec.shapes[type.name] ?? { kind: "any" };
		const previousType = declaredBefore.get(type.name);
		const previous = previousType ? (before?.shapes[type.name] ?? { kind: "any" }) : null;
		const mark: LineMark = !before
			? "same"
			: !previousType
				? "added"
				: changed.has(type.name)
					? "changed"
					: "same";
		return {
			name: type.name,
			current,
			previous,
			description: type.description,
			summary: summaryOf(current),
			mark,
		};
	});
	for (const type of before?.types ?? []) {
		if (inSpec.has(type.name)) continue;
		const previous = before?.shapes[type.name] ?? { kind: "any" };
		rows.push({
			name: type.name,
			current: null,
			previous,
			description: type.description,
			summary: summaryOf(previous),
			mark: "removed",
		});
	}
	return rows;
}

/** The type rows the toolbar's filter text and "Changed only" leave (TS27). Tags do not apply. */
export function filterTypes(
	rows: readonly TypeRow[],
	filter: { text: string; changedOnly: boolean },
): TypeRow[] {
	const words = filter.text.toLowerCase().split(/\s+/).filter(Boolean);
	return rows.filter(
		(row) =>
			(!filter.changedOnly || row.mark !== "same") &&
			words.every((word) => row.name.toLowerCase().includes(word)),
	);
}

/** An operation that names a type directly, and the parts it names it in. */
export interface TypeUse {
	operation: string;
	/** In the operation's order: `parameters`, `request`, then each `response:<status>`. */
	parts: Exclude<OperationPart, "operation">[];
}

/** Whether `node` names `name` without going through another named shape. */
function namesDirectly(node: ShapeNode | undefined, name: string): boolean {
	if (!node) return false;
	switch (node.kind) {
		case "named":
			return node.name === name;
		case "object":
			return node.fields.some((field) => namesDirectly(field.node, name));
		case "array":
			return namesDirectly(node.items, name);
		case "alternatives":
			return node.of.some((member) => namesDirectly(member, name));
		default:
			return false;
	}
}

/**
 * The operations of `model` that name type `name` directly (TS26): in their parameters, their
 * request body or a response's body, as the part's own shape or inside the part's inline shape.
 * An operation that reaches the type only through another named type does not use it directly.
 */
export function usedBy(model: ApiModel, name: string): TypeUse[] {
	const uses: TypeUse[] = [];
	for (const operation of model.operations) {
		const parts: TypeUse["parts"] = [];
		if (namesDirectly(operation.parameters?.root, name)) parts.push("parameters");
		if (namesDirectly(operation.request?.shape.root, name)) parts.push("request");
		for (const response of operation.responses)
			if (namesDirectly(response.body?.shape.root, name)) parts.push(`response:${response.status}`);
		if (parts.length > 0) uses.push({ operation: operation.key, parts });
	}
	return uses;
}

/**
 * Where an operation uses a type, as its "Used by" chip says (TS26): "request", "200",
 * "parameters, 404" for an HTTP API; "input", "result", "InviteError" for a code interface,
 * whose errors are named by their type.
 */
export function whereUsed(use: TypeUse, model: ApiModel): string {
	const code = model.interfaceType === "code";
	const operation = model.operations.find((candidate) => candidate.key === use.operation);
	return use.parts
		.map((part) => {
			if (!part.startsWith("response:")) return code && part === "parameters" ? "input" : part;
			const status = part.slice("response:".length);
			if (!code) return status;
			if (status.startsWith("2")) return "result";
			const response = operation?.responses.find((candidate) => candidate.status === status);
			return response?.label ?? status;
		})
		.join(", ");
}

/** A piece of a line of text: plain, or the name of a type as written, which is a link (TS28). */
interface TextPiece {
	text: string;
	/** The type the piece names; null for plain text. */
	type: string | null;
}

/**
 * How the declared types are written in a view, each mapped to its type: as declared in the
 * Schema view, and as the Code view's declarations name them (`pascalCase`) there. Where two
 * types are written alike, the first declared wins.
 */
export function typeSpellings(
	types: readonly string[],
	view: "schema" | "code",
): ReadonlyMap<string, string> {
	const spellings = new Map<string, string>();
	for (const type of types) {
		const written = view === "code" ? pascalCase(type) : type;
		if (!spellings.has(written)) spellings.set(written, type);
	}
	return spellings;
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * `text` cut into pieces, each spelling of `spellings` that stands as a word of its own
 * (`Photo` in `Photo[]`, not in `PhotoPage`) a piece that names its type.
 */
export function linkPieces(text: string, spellings: ReadonlyMap<string, string>): TextPiece[] {
	if (spellings.size === 0 || text === "") return [{ text, type: null }];
	// Longest first, so `PhotoPage` is not cut short at `Photo`.
	const alternatives = [...spellings.keys()]
		.sort((left, right) => right.length - left.length)
		.map(escapeRegExp)
		.join("|");
	const pattern = new RegExp(`(^|[^A-Za-z0-9_])(${alternatives})(?![A-Za-z0-9_])`, "g");
	const pieces: TextPiece[] = [];
	let last = 0;
	for (const match of text.matchAll(pattern)) {
		const start = (match.index ?? 0) + match[1]!.length;
		if (start > last) pieces.push({ text: text.slice(last, start), type: null });
		pieces.push({ text: match[2]!, type: spellings.get(match[2]!) ?? null });
		last = start + match[2]!.length;
	}
	if (last < text.length) pieces.push({ text: text.slice(last), type: null });
	return pieces;
}
