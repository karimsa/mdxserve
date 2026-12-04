import type { TypeRef } from "./declarations";
import { literals, type Dialect } from "./dialect";

function type(ref: TypeRef): string {
	switch (ref.kind) {
		case "name":
			return ref.name;
		case "array": {
			const items = type(ref.items);
			return /[ |]/.test(items) ? `(${items})[]` : `${items}[]`;
		}
		case "union":
			return ref.of.map(type).join(" | ") || "never";
		case "any":
			return "unknown";
		case "scalar": {
			const { node } = ref;
			if (node.values && node.values.length > 0) return literals(node.values).join(" | ");
			if (node.type === "string") return node.format === "binary" ? "Blob" : "string";
			if (node.type === "boolean") return "boolean";
			return "number";
		}
	}
}

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

/** TypeScript: an `interface`, `name?:` when optional, `| null` when nullable, names as written. */
export const typescript: Dialect = {
	type,
	field({ field, type: ref }) {
		const name = IDENTIFIER.test(field.name) ? field.name : JSON.stringify(field.name);
		const written = type(ref) + (field.nullable ? " | null" : "");
		return [`  ${name}${field.required ? "" : "?"}: ${written};`];
	},
	open: (declaration) => [`interface ${declaration.name} {`],
	close: "}",
	separator: "",
	empty: [],
	alias: (name, written) => `type ${name} = ${written};`,
	usesFirst: false,
};
