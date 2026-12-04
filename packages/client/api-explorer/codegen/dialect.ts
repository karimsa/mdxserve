import type { Declaration, FieldDeclaration, TypeRef } from "./declarations";

/** How one language writes declarations (design, "Code generation"). It writes no comments (S48). */
export interface Dialect {
	/** A type as written in a field or alias, before optional and nullable. */
	type(ref: TypeRef): string;
	/** A field's lines, without the separator between fields. */
	field(field: FieldDeclaration): string[];
	/** The lines that open an object's declaration. */
	open(declaration: Extract<Declaration, { kind: "object" }>): string[];
	/** The line that closes it, or null when indentation closes it. */
	close: string | null;
	/** Between fields: `,` for a Java record's components. */
	separator: string;
	/** The body of an object with no field, where the language needs one. */
	empty: string[];
	alias(name: string, type: string): string;
	/** Python declares what a class uses before the class. */
	usesFirst: boolean;
}

/** The JSON literal of each allowed value. */
export function literals(values: readonly (string | number)[]): string[] {
	return values.map((value) => JSON.stringify(value));
}
