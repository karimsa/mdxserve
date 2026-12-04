import type { FieldTarget, Item } from "./lines";
import type { ApiModel, DifferenceAt, Field, ScalarNode, Shape, ShapeNode } from "./model";

/** A value of each format, for a string field with no example, default or allowed values. */
const STRING_FORMATS: Readonly<Record<string, string>> = {
	"date-time": "2026-01-01T00:00:00Z",
	date: "2026-01-01",
	time: "12:00:00",
	uuid: "00000000-0000-4000-8000-000000000000",
	email: "user@example.com",
	uri: "https://example.com",
	url: "https://example.com",
	hostname: "example.com",
	ipv4: "192.0.2.1",
	ipv6: "2001:db8::1",
	byte: "U3dhZ2dlcg==",
	binary: "<binary>",
};

/** A value made from a scalar's type: its first allowed value, else one in its limits. */
function scalarValue(node: ScalarNode): unknown {
	if (node.values && node.values.length > 0) return node.values[0];
	if (node.type === "boolean") return true;
	if (node.type === "integer" || node.type === "number") {
		const { minimum, maximum, exclusiveMinimum } = node.limits;
		if (minimum !== null) return exclusiveMinimum ? minimum + 1 : minimum;
		if (maximum !== null && maximum < 0) return maximum;
		return 0;
	}
	return (node.format && STRING_FORMATS[node.format]) ?? "string";
}

interface Context {
	shapes: ApiModel["shapes"];
	at: DifferenceAt;
	trail: readonly string[];
	/** Named shapes being expanded, so a recursive shape ends. */
	open: ReadonlySet<string>;
	indent: string;
}

const INDENT = "  ";

/**
 * The Example view's items for a shape: a JSON value, one line per field, each line carrying
 * its field. The spec's own example is used where it gives one (`Field.example`, then its
 * default), else a value made from the types. A named shape is written out in place, once per
 * path; a recursive one ends in `{}`.
 */
export function exampleItems(shape: Shape, shapes: ApiModel["shapes"], at: DifferenceAt): Item[] {
	return [
		nodeItem("$", "", shape.root, {
			shapes,
			at,
			trail: [],
			open: new Set(),
			indent: "",
		}),
	];
}

function target(context: Context): FieldTarget[] {
	return [{ at: context.at, trail: context.trail }];
}

function nodeItem(key: string, label: string, node: ShapeNode, context: Context): Item {
	const head = `${context.indent}${label}`;
	switch (node.kind) {
		case "object": {
			if (node.fields.length === 0)
				return { kind: "line", key, lines: [`${head}{}`], targets: target(context) };
			return {
				kind: "group",
				key,
				open: [`${head}{`],
				children: node.fields.map((field) => fieldItem(field, context)),
				close: `${context.indent}}`,
				separator: ",",
				targets: target(context),
			};
		}
		case "array":
			return {
				kind: "group",
				key,
				open: [`${head}[`],
				children: [
					nodeItem("[]", "", node.items, {
						...context,
						trail: [...context.trail, "[]"],
						indent: context.indent + INDENT,
					}),
				],
				close: `${context.indent}]`,
				separator: ",",
				targets: target(context),
			};
		case "named": {
			const named = context.shapes[node.name];
			if (!named || context.open.has(node.name))
				return { kind: "line", key, lines: [`${head}{}`], targets: target(context) };
			// The named shape's own fields are its differences' place; this line stays the field's.
			const inner = nodeItem(key, label, named, {
				...context,
				at: { shape: node.name },
				trail: [],
				open: new Set([...context.open, node.name]),
			});
			return { ...inner, targets: [...target(context), ...inner.targets] };
		}
		case "alternatives": {
			const [first] = node.of;
			if (!first) return { kind: "line", key, lines: [`${head}null`], targets: target(context) };
			const inner = nodeItem(key, label, first, { ...context, trail: [...context.trail, "|0"] });
			return { ...inner, targets: [...target(context), ...inner.targets] };
		}
		case "scalar":
			return scalarLine(key, head, scalarValue(node), context);
		case "any":
			return scalarLine(key, head, null, context);
	}
}

function scalarLine(key: string, head: string, value: unknown, context: Context): Item {
	return {
		kind: "line",
		key,
		lines: [`${head}${JSON.stringify(value)}`],
		targets: target(context),
	};
}

function fieldItem(field: Field, context: Context): Item {
	const fieldContext: Context = {
		...context,
		trail: [...context.trail, field.name],
		indent: context.indent + INDENT,
	};
	const label = `${JSON.stringify(field.name)}: `;
	const given = field.example !== undefined ? field.example : field.defaultValue;
	if (given !== undefined) return valueItem(field.name, label, given, fieldContext);
	return nodeItem(field.name, label, field.node, fieldContext);
}

/** A value the spec gives, written out as JSON with the same keys and trails as a made one. */
function valueItem(key: string, label: string, value: unknown, context: Context): Item {
	const head = `${context.indent}${label}`;
	const child = (childKey: string, childLabel: string, childValue: unknown, segment: string) =>
		valueItem(childKey, childLabel, childValue, {
			...context,
			trail: [...context.trail, segment],
			indent: context.indent + INDENT,
		});
	if (Array.isArray(value) && value.length > 0)
		return {
			kind: "group",
			key,
			open: [`${head}[`],
			children: value.map((item, index) =>
				child(index === 0 ? "[]" : `[]${index}`, "", item, "[]"),
			),
			close: `${context.indent}]`,
			separator: ",",
			targets: target(context),
		};
	if (value !== null && typeof value === "object" && !Array.isArray(value)) {
		const entries = Object.entries(value);
		if (entries.length > 0)
			return {
				kind: "group",
				key,
				open: [`${head}{`],
				children: entries.map(([name, entry]) =>
					child(name, `${JSON.stringify(name)}: `, entry, name),
				),
				close: `${context.indent}}`,
				separator: ",",
				targets: target(context),
			};
	}
	return scalarLine(key, head, value ?? null, context);
}
