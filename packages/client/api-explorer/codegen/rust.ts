import { snakeCase, type TypeRef } from "./declarations";
import type { Dialect } from "./dialect";

function type(ref: TypeRef): string {
	switch (ref.kind) {
		case "name":
			return ref.name;
		case "array":
			return `Vec<${type(ref.items)}>`;
		// An untagged alternative is decoded later from the JSON value.
		case "union":
		case "any":
			return "serde_json::Value";
		case "scalar": {
			const { node } = ref;
			if (node.type === "string") return node.format === "binary" ? "Vec<u8>" : "String";
			if (node.type === "boolean") return "bool";
			if (node.type === "integer") return node.format === "int32" ? "i32" : "i64";
			return node.format === "float" ? "f32" : "f64";
		}
	}
}

const KEYWORDS = new Set([
	"as",
	"async",
	"await",
	"break",
	"const",
	"continue",
	"crate",
	"dyn",
	"else",
	"enum",
	"extern",
	"false",
	"fn",
	"for",
	"if",
	"impl",
	"in",
	"let",
	"loop",
	"match",
	"mod",
	"move",
	"mut",
	"pub",
	"ref",
	"return",
	"static",
	"struct",
	"trait",
	"true",
	"type",
	"unsafe",
	"use",
	"where",
	"while",
]);

/** A name in snake case, a keyword written raw (`r#type`). */
export function rustName(name: string): string {
	const snake = snakeCase(name);
	return KEYWORDS.has(snake) ? `r#${snake}` : snake;
}

/** Rust: a serde struct, `Option<...>` when optional or nullable, `snake_case` names with `rename`. */
export const rust: Dialect = {
	type,
	field({ field, type: ref }) {
		const snake = snakeCase(field.name);
		const name = rustName(field.name);
		const written = type(ref);
		const optional = !field.required || field.nullable;
		const line = `    pub ${name}: ${optional ? `Option<${written}>` : written},`;
		if (snake === field.name) return [line];
		return [`    #[serde(rename = ${JSON.stringify(field.name)})]`, line];
	},
	open: (declaration) => ["#[derive(Serialize, Deserialize)]", `pub struct ${declaration.name} {`],
	close: "}",
	separator: "",
	empty: [],
	alias: (name, written) => `pub type ${name} = ${written};`,
	usesFirst: false,
};
