import type { FieldTarget } from "../lines";
import type { ApiModel, DifferenceAt, Field, ScalarNode, Shape, ShapeNode } from "../model";

/**
 * What every language's generator starts from: the declarations a shape needs, found by one walk
 * from its root. An inline object gets a declaration named after its parent and field
 * (`CreateUploadRequestResize`); a named shape keeps its name and is declared once. Each
 * declaration knows where its fields' differences are.
 */

export interface FieldDeclaration {
	field: Field;
	/** The field's type, as the language writes it (before optional or nullable apply). */
	type: TypeRef;
	targets: FieldTarget[];
}

/**
 * `key` is what the Diff view pairs the two specs' declarations by: the named shape, or the
 * place of an inline object in its part. Never the name, which follows the operation's
 * `operationId` and so can change when nothing in the shape does.
 */
export type Declaration =
	| {
			kind: "object";
			key: string;
			name: string;
			fields: FieldDeclaration[];
			targets: FieldTarget[];
	  }
	| { kind: "alias"; key: string; name: string; type: TypeRef; targets: FieldTarget[] };

/** A type, before a language writes it. */
export type TypeRef =
	| { kind: "name"; name: string }
	| { kind: "array"; items: TypeRef }
	| { kind: "scalar"; node: ScalarNode }
	| { kind: "union"; of: TypeRef[] }
	| { kind: "any" };

/** Upper camel case from any name: `content-type` → `ContentType`, `photoId` → `PhotoId`. */
export function pascalCase(name: string): string {
	const words = name.split(/[^A-Za-z0-9]+/).filter(Boolean);
	const joined = words.map((word) => word[0]!.toUpperCase() + word.slice(1)).join("");
	if (joined === "") return "Value";
	return /^[0-9]/.test(joined) ? `Value${joined}` : joined;
}

/** Lower camel case: `Content-MD5` → `contentMD5`, `size_bytes` → `sizeBytes`. */
export function camelCase(name: string): string {
	const pascal = pascalCase(name);
	return pascal[0]!.toLowerCase() + pascal.slice(1);
}

/** Snake case: `sizeBytes` → `size_bytes`, `Content-MD5` → `content_md5`. */
export function snakeCase(name: string): string {
	const snake = name
		.replace(/([a-z0-9])([A-Z])/g, "$1_$2")
		.replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2")
		.replace(/[^A-Za-z0-9]+/g, "_")
		.replace(/^_+|_+$/g, "")
		.toLowerCase();
	if (snake === "") return "value";
	return /^[0-9]/.test(snake) ? `value_${snake}` : snake;
}

interface Pending {
	name: string;
	node: ShapeNode;
	at: DifferenceAt;
	trail: readonly string[];
}

/** The declarations `shape` needs, its own first. */
export function collectDeclarations(
	shape: Shape,
	shapes: ApiModel["shapes"],
	at: DifferenceAt,
): Declaration[] {
	const declarations: Declaration[] = [];
	const queue: Pending[] = [];
	const taken = new Set<string>();

	const enqueue = (pending: Pending): string => {
		let name = pending.name;
		for (let counter = 2; taken.has(name); counter++) name = `${pending.name}${counter}`;
		taken.add(name);
		queue.push({ ...pending, name });
		return name;
	};
	const named = new Map<string, string>();
	const nameOfShape = (shapeName: string): string => {
		const known = named.get(shapeName);
		if (known !== undefined) return known;
		const node = shapes[shapeName] ?? { kind: "any" };
		const name = enqueue({
			name: pascalCase(shapeName),
			node,
			at: { shape: shapeName },
			trail: [],
		});
		named.set(shapeName, name);
		return name;
	};

	const typeOf = (
		node: ShapeNode,
		owner: Pending,
		trail: readonly string[],
		hint: string,
	): TypeRef => {
		switch (node.kind) {
			case "named":
				return { kind: "name", name: nameOfShape(node.name) };
			case "object":
				return {
					kind: "name",
					name: enqueue({ name: owner.name + pascalCase(hint), node, at: owner.at, trail }),
				};
			case "array":
				return { kind: "array", items: typeOf(node.items, owner, [...trail, "[]"], `${hint}Item`) };
			case "alternatives":
				return {
					kind: "union",
					of: node.of.map((option, index) =>
						typeOf(option, owner, [...trail, `|${index}`], `${hint}Option${index + 1}`),
					),
				};
			case "scalar":
				return { kind: "scalar", node };
			case "any":
				return { kind: "any" };
		}
	};

	// The shape's own declaration: a named root is that shape's, under the shape's name.
	if (shape.root.kind === "named") nameOfShape(shape.root.name);
	else enqueue({ name: pascalCase(shape.name), node: shape.root, at, trail: [] });

	for (let index = 0; index < queue.length; index++) {
		const pending = queue[index]!;
		const targets: FieldTarget[] = [{ at: pending.at, trail: pending.trail }];
		const key = JSON.stringify(
			"shape" in pending.at ? [pending.at.shape, pending.trail] : pending.trail,
		);
		// The part's own differences (its media type, its root) belong on the first declaration.
		if (index === 0 && !("operation" in pending.at && pending.at === at))
			targets.unshift({ at, trail: [] });
		if (pending.node.kind === "object") {
			declarations.push({
				kind: "object",
				key,
				name: pending.name,
				targets,
				fields: pending.node.fields.map((field) => {
					const trail = [...pending.trail, field.name];
					return {
						field,
						type: typeOf(field.node, pending, trail, field.name),
						targets: [{ at: pending.at, trail }],
					};
				}),
			});
		} else {
			declarations.push({
				kind: "alias",
				key,
				name: pending.name,
				targets,
				type: typeOf(pending.node, pending, pending.trail, ""),
			});
		}
	}
	return declarations;
}
