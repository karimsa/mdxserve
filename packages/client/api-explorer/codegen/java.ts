import { camelCase, type TypeRef } from "./declarations";
import type { Dialect } from "./dialect";

const BOXED: Readonly<Record<string, string>> = {
	long: "Long",
	int: "Integer",
	double: "Double",
	float: "Float",
	boolean: "Boolean",
};

/** A primitive's boxed type (`long` → `Long`); any other type as it is. */
export const boxed = (written: string) => BOXED[written] ?? written;

function type(ref: TypeRef): string {
	switch (ref.kind) {
		case "name":
			return ref.name;
		case "array":
			return `List<${boxed(type(ref.items))}>`;
		case "union":
		case "any":
			return "Object";
		case "scalar": {
			const { node } = ref;
			if (node.type === "string") return node.format === "binary" ? "byte[]" : "String";
			if (node.type === "boolean") return "boolean";
			if (node.type === "integer") return node.format === "int32" ? "int" : "long";
			return node.format === "float" ? "float" : "double";
		}
	}
}

/** Java: a `record`, `@Nullable` (and a boxed type) when optional or nullable, `camelCase` names. */
export const java: Dialect = {
	type,
	field({ field, type: ref }) {
		const name = camelCase(field.name);
		const optional = !field.required || field.nullable;
		const written = optional ? `@Nullable ${boxed(type(ref))}` : type(ref);
		const renamed = name === field.name ? "" : `@JsonProperty(${JSON.stringify(field.name)}) `;
		return [`    ${renamed}${written} ${name}`];
	},
	open: (declaration) => [`public record ${declaration.name}(`],
	close: ") {}",
	separator: ",",
	empty: [],
	alias: (name, written) => `public record ${name}(${written} value) {}`,
	usesFirst: false,
};
