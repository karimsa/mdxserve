import type { TypeRef } from "./declarations";
import { literals, type Dialect } from "./dialect";

function type(ref: TypeRef): string {
	switch (ref.kind) {
		case "name":
			return ref.name;
		case "array":
			return `list[${type(ref.items)}]`;
		case "union":
			return ref.of.map(type).join(" | ") || "Never";
		case "any":
			return "Any";
		case "scalar": {
			const { node } = ref;
			if (node.values && node.values.length > 0)
				return `Literal[${literals(node.values).join(", ")}]`;
			if (node.type === "string") return node.format === "binary" ? "bytes" : "str";
			if (node.type === "boolean") return "bool";
			return node.type === "integer" ? "int" : "float";
		}
	}
}

/** Python: a `TypedDict`, `NotRequired[...]` when optional, `| None` when nullable, names as written. */
export const python: Dialect = {
	type,
	field({ field, type: ref }) {
		const written = type(ref) + (field.nullable ? " | None" : "");
		return [`    ${field.name}: ${field.required ? written : `NotRequired[${written}]`}`];
	},
	open: (declaration) => [`class ${declaration.name}(TypedDict):`],
	close: null,
	separator: "",
	empty: ["    pass"],
	alias: (name, written) => `${name} = ${written}`,
	usesFirst: true,
};
