import { pascalCase, type TypeRef } from "./declarations";
import type { Dialect } from "./dialect";

function type(ref: TypeRef): string {
	switch (ref.kind) {
		case "name":
			return ref.name;
		case "array":
			return `[]${type(ref.items)}`;
		// Go has no union: an alternative is decoded later from the raw JSON.
		case "union":
			return "json.RawMessage";
		case "any":
			return "any";
		case "scalar": {
			const { node } = ref;
			if (node.type === "string") return node.format === "binary" ? "[]byte" : "string";
			if (node.type === "boolean") return "bool";
			if (node.type === "integer") return node.format === "int32" ? "int32" : "int64";
			return node.format === "float" ? "float32" : "float64";
		}
	}
}

/** A type that already has a zero value of "absent": a slice, a map, an interface. */
export function canBeNil(written: string): boolean {
	return written.startsWith("[]") || written === "any" || written === "json.RawMessage";
}

/** Go: a struct with `json` tags, a pointer and `omitempty` when optional, a pointer when nullable, exported names. */
export const go: Dialect = {
	type,
	field({ field, type: ref }) {
		const written = type(ref);
		const pointer = (!field.required || field.nullable) && !canBeNil(written);
		const tag = `json:"${field.name}${field.required ? "" : ",omitempty"}"`;
		return [`\t${pascalCase(field.name)} ${pointer ? "*" : ""}${written} \`${tag}\``];
	},
	open: (declaration) => [`type ${declaration.name} struct {`],
	close: "}",
	separator: "",
	empty: [],
	alias: (name, written) => `type ${name} ${written}`,
	usesFirst: false,
};
