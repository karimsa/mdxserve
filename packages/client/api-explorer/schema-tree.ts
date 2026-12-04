import { differencesAt, pairByKey, type FieldTarget, type LineMark } from "./lines";
import type {
	ApiModel,
	DescriptionNodes,
	Difference,
	DifferenceAt,
	Field,
	ScalarNode,
	Shape,
	ShapeNode,
} from "./model";

/** One row of the Schema view's field tree. */
export interface SchemaRow {
	key: string;
	name: string;
	/** `string · uuid`, `Photo[]`, `"a" | "b"`. */
	type: string;
	place: Field["place"];
	required: boolean;
	nullable: boolean;
	deprecated: boolean;
	/** Allowed values, default and limits, each as a short chip. */
	facts: string[];
	description: DescriptionNodes | null;
	mark: LineMark;
	details: string[];
	breaksExistingClients: boolean;
	needsNewServer: boolean;
	/** The rows of the field's object (or its array's object); a named shape's when it has one. */
	children: SchemaRow[];
	/** A named shape already open above this row: its fields are not repeated. */
	recursive: boolean;
}

/** A scalar's label: its type and format, or its allowed values. */
function scalarLabel(node: ScalarNode): string {
	return node.format ? `${node.type} · ${node.format}` : node.type;
}

/** A node's type as the Schema view writes it beside a field's name. */
function typeLabel(node: ShapeNode): string {
	switch (node.kind) {
		case "object":
			return "object";
		case "named":
			return node.name;
		case "array": {
			const items = typeLabel(node.items);
			return items.includes(" ") ? `(${items})[]` : `${items}[]`;
		}
		case "alternatives":
			return node.of.map(typeLabel).join(" | ") || "never";
		case "any":
			return "any";
		case "scalar":
			return scalarLabel(node);
	}
}

/** The scalar under a field, through arrays and alternatives of one. */
function scalarOf(node: ShapeNode): ScalarNode | null {
	if (node.kind === "scalar") return node;
	if (node.kind === "array") return scalarOf(node.items);
	return null;
}

function numberLimit(bound: number, exclusive: boolean, symbol: "≥" | "≤"): string {
	const strict = symbol === "≥" ? ">" : "<";
	return `${exclusive ? strict : symbol} ${bound}`;
}

/** The chips under a field: its allowed values, default and limits. */
function fieldFacts(field: Field): string[] {
	const facts: string[] = [];
	const scalar = scalarOf(field.node);
	if (scalar?.values) facts.push(...scalar.values.map((value) => JSON.stringify(value)));
	if (field.defaultValue !== undefined) facts.push(`default ${JSON.stringify(field.defaultValue)}`);
	if (scalar) {
		const { limits } = scalar;
		if (limits.minimum !== null)
			facts.push(numberLimit(limits.minimum, limits.exclusiveMinimum, "≥"));
		if (limits.maximum !== null)
			facts.push(numberLimit(limits.maximum, limits.exclusiveMaximum, "≤"));
		if (limits.minLength !== null) facts.push(`min length ${limits.minLength}`);
		if (limits.maxLength !== null) facts.push(`max length ${limits.maxLength}`);
		if (limits.pattern !== null) facts.push(limits.pattern);
	}
	return facts;
}

interface Side {
	node: ShapeNode;
	at: DifferenceAt;
	trail: readonly string[];
	open: ReadonlySet<string>;
}

interface Walk {
	beforeShapes: ApiModel["shapes"];
	afterShapes: ApiModel["shapes"];
	differences: readonly Difference[];
	/** Without a comparison every row is unmarked. */
	compare: boolean;
}

/** The fields under a node: an object's, its array items' or its named shape's. */
function fieldsOf(
	side: Side,
	shapes: ApiModel["shapes"],
): {
	fields: Field[];
	at: DifferenceAt;
	trail: readonly string[];
	open: ReadonlySet<string>;
	recursive: boolean;
} | null {
	let { node, at, trail, open } = side;
	for (;;) {
		if (node.kind === "object") return { fields: node.fields, at, trail, open, recursive: false };
		if (node.kind === "array") {
			trail = [...trail, "[]"];
			node = node.items;
			continue;
		}
		if (node.kind === "named") {
			if (open.has(node.name)) return { fields: [], at, trail, open, recursive: true };
			const named = shapes[node.name];
			if (!named) return null;
			open = new Set([...open, node.name]);
			at = { shape: node.name };
			trail = [];
			node = named;
			continue;
		}
		return null;
	}
}

function rowsOf(
	before: Side | null,
	after: Side | null,
	walk: Walk,
): { rows: SchemaRow[]; recursive: boolean } {
	const beforeFields = before ? fieldsOf(before, walk.beforeShapes) : null;
	const afterFields = after ? fieldsOf(after, walk.afterShapes) : null;
	const recursive = Boolean(
		(afterFields ?? beforeFields)?.recursive && !(afterFields ?? beforeFields)?.fields.length,
	);
	const keyed = (fields: { fields: Field[] } | null) =>
		(fields?.fields ?? []).map((field) => ({ key: field.name, field }));
	const rows = pairByKey(keyed(beforeFields), keyed(afterFields)).map((pair) => {
		const shown = (pair.after ?? pair.before)!.field;
		const sideOf = (entry: { field: Field } | null, fields: typeof beforeFields): Side | null =>
			entry && fields
				? {
						node: entry.field.node,
						at: fields.at,
						trail: [...fields.trail, entry.field.name],
						open: fields.open,
					}
				: null;
		const beforeSide = sideOf(pair.before, beforeFields);
		const afterSide = sideOf(pair.after, afterFields);
		const targets: FieldTarget[] = [afterSide ?? beforeSide!].map((side) => ({
			at: side.at,
			trail: side.trail,
		}));
		const found = walk.compare ? differencesAt(walk.differences, targets, true) : [];
		const mark: LineMark = !walk.compare
			? "same"
			: !pair.after
				? "removed"
				: !pair.before
					? "added"
					: found.length > 0
						? "changed"
						: "same";
		// An added or removed field's insides are all new or all gone: no marks below it.
		const childWalk = mark === "added" || mark === "removed" ? { ...walk, compare: false } : walk;
		const children = rowsOf(
			mark === "added" ? null : beforeSide,
			mark === "removed" ? null : afterSide,
			childWalk,
		);
		return {
			key: shown.name,
			name: shown.name,
			type: typeLabel(shown.node),
			place: shown.place,
			required: shown.required,
			nullable: shown.nullable,
			deprecated: shown.deprecated,
			facts: fieldFacts(shown),
			description: shown.description,
			mark,
			details: found.flatMap((difference) => difference.details),
			breaksExistingClients: found.some((difference) => difference.breaksExistingClients),
			needsNewServer: found.some((difference) => difference.needsNewServer),
			children: children.rows,
			recursive: children.recursive,
		};
	});
	return { rows, recursive };
}

/** A shape with no fields of its own (a scalar, an array of scalars): one row for the whole value. */
function bodyRow(shape: Shape, at: DifferenceAt, walk: Walk, mark: LineMark): SchemaRow {
	const found = walk.compare ? differencesAt(walk.differences, [{ at, trail: [] }], true) : [];
	return {
		key: "$",
		name: shape.name,
		type: typeLabel(shape.root),
		place: null,
		required: true,
		nullable: false,
		deprecated: false,
		facts: [],
		description: null,
		mark: found.length > 0 && mark === "same" ? "changed" : mark,
		details: found.flatMap((difference) => difference.details),
		breaksExistingClients: found.some((difference) => difference.breaksExistingClients),
		needsNewServer: found.some((difference) => difference.needsNewServer),
		children: [],
		recursive: false,
	};
}

/**
 * The Schema view's rows for one shape, or (with both `before` and `after`) the two walked
 * together with each added, removed and changed field marked (S44). Named shapes are opened in
 * place; one already open above a row is not opened again.
 */
export function schemaRows(options: {
	before: { shape: Shape; shapes: ApiModel["shapes"] } | null;
	after: { shape: Shape; shapes: ApiModel["shapes"] } | null;
	at: DifferenceAt;
	differences: readonly Difference[];
	/**
	 * Whether both specs have the operation. Then a shape only one of them has is a part the
	 * spec added or removed, and its rows are marked so.
	 */
	comparing?: boolean;
}): SchemaRow[] {
	const { before, after, at, differences } = options;
	const oneSided = Boolean(options.comparing) && !(before && after);
	const walk: Walk = {
		beforeShapes: before?.shapes ?? {},
		afterShapes: after?.shapes ?? {},
		differences,
		compare: Boolean(before && after) || oneSided,
	};
	const side = (entry: typeof before): Side | null =>
		entry ? { node: entry.shape.root, at, trail: [], open: new Set() } : null;
	const shown = (after ?? before)!;
	const hasFields =
		(after && fieldsOf(side(after)!, after.shapes)) ||
		(before && fieldsOf(side(before)!, before.shapes));
	if (!hasFields)
		return [bodyRow(shown.shape, at, walk, !oneSided ? "same" : after ? "added" : "removed")];
	return rowsOf(side(before), side(after), walk).rows;
}
