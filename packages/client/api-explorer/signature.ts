import { canBeNil } from "./codegen/go";
import { camelCase, collectDeclarations, pascalCase, type TypeRef } from "./codegen/declarations";
import { typeWriter } from "./codegen/index";
import { boxed } from "./codegen/java";
import { rustName } from "./codegen/rust";
import type { DiffLine } from "./lines";
import type { ApiModel, Operation } from "./model";
import type { CodeLanguage } from "./settings";

/**
 * A code interface's methods (TS30, TS32, TS33): the row's text and the signature in each Code
 * language, with the types the Code view's declarations give them. A signature never says
 * whether the method is asynchronous, and states no error: the Result accordion lists those.
 */

/** One parameter of a method: a field of its input (TS7). */
interface Parameter {
	name: string;
	type: TypeRef;
	required: boolean;
	nullable: boolean;
}

const isSuccess = (status: string) => status.startsWith("2");

/** The method's parameters: its input's fields, or one `input` when its input is no object. */
function parametersOf(operation: Operation, model: ApiModel): Parameter[] {
	const input = operation.parameters;
	if (!input) return [];
	const [own] = collectDeclarations(input, model.shapes, {
		operation: operation.key,
		part: "parameters",
	});
	if (!own) return [];
	if (own.kind === "alias")
		return [{ name: "input", type: own.type, required: true, nullable: false }];
	return own.fields.map(({ field, type }) => ({
		name: field.name,
		type,
		required: field.required,
		nullable: field.nullable,
	}));
}

/** The result's type (TS8), as the Code view declares it; null when the method returns nothing. */
function resultOf(operation: Operation, model: ApiModel): TypeRef | null {
	const result = operation.responses.find((response) => isSuccess(response.status));
	const shape = result?.body?.shape;
	if (!result || !shape) return null;
	if (shape.root.kind === "named") return { kind: "name", name: pascalCase(shape.root.name) };
	const [own] = collectDeclarations(shape, model.shapes, {
		operation: operation.key,
		part: `response:${result.status}`,
	});
	if (!own) return null;
	return own.kind === "object" ? { kind: "name", name: own.name } : own.type;
}

/** How each language writes "returns nothing" in a method's row. */
const NOTHING: Readonly<Record<CodeLanguage, string>> = {
	typescript: "void",
	python: "None",
	go: "",
	rust: "()",
	java: "void",
};

/** What a method's row says (TS30): `static`, its name, its parameters' names and its result's type. */
export interface MethodRow {
	isStatic: boolean;
	name: string;
	parameters: string[];
	/** In the Code language; empty when the language writes nothing for "returns nothing" (Go). */
	result: string;
}

export function methodRow(
	operation: Operation,
	model: ApiModel,
	language: CodeLanguage,
): MethodRow {
	const result = resultOf(operation, model);
	return {
		isStatic: operation.isStatic,
		name: methodName(operation),
		parameters: parametersOf(operation, model).map((parameter) => parameter.name),
		result: result ? typeWriter(language)(result) : NOTHING[language],
	};
}

/** The method's name: `invite`; the operation's method and path for one with no name. */
function methodName(operation: Operation): string {
	return operation.name ?? `${operation.method} ${operation.path}`;
}

/** How a chip or a heading names a method: `InviteService.invite`, or its name alone outside a service. */
export function methodLabel(operation: Operation): string {
	const name = methodName(operation);
	return operation.service ? `${operation.service}.${name}` : name;
}

/** `head(`, one parameter per line, `tail`; `head` and `tail` on one line with no parameter. */
function lines(head: string, parameters: string[], indent: string, tail: string): string[] {
	if (parameters.length === 0) return [`${head}()${tail}`];
	return [`${head}(`, ...parameters.map((parameter) => indent + parameter), `)${tail}`];
}

/**
 * A method's signature in `language` (TS32): its name, each parameter with its type, optional
 * ones as optional, its result's type, and `static`, one parameter per line so a changed
 * signature is a line diff (TS33).
 */
export function signature(operation: Operation, model: ApiModel, language: CodeLanguage): string[] {
	const write = typeWriter(language);
	const parameters = parametersOf(operation, model);
	const result = resultOf(operation, model);
	const name = methodName(operation);
	const optional = (parameter: Parameter) => !parameter.required || parameter.nullable;
	switch (language) {
		case "typescript": {
			const written = parameters.map(
				(parameter) =>
					`${parameter.name}${parameter.required ? "" : "?"}: ${write(parameter.type)}${parameter.nullable ? " | null" : ""},`,
			);
			const head = `${operation.isStatic ? "static " : ""}${name}`;
			return lines(head, written, "  ", `: ${result ? write(result) : "void"};`);
		}
		case "python": {
			const written = parameters.map((parameter) => {
				const type = `${write(parameter.type)}${optional(parameter) ? " | None" : ""}`;
				return `${parameter.name}: ${type}${parameter.required ? "" : " = None"},`;
			});
			const tail = ` -> ${result ? write(result) : "None"}: ...`;
			const self = operation.isStatic ? [] : ["self"];
			const head = `def ${name}`;
			const signatureLines =
				written.length === 0
					? [`${head}(${self.join("")})${tail}`]
					: lines(head, [...self.map((word) => `${word},`), ...written], "    ", tail);
			return operation.isStatic ? ["@staticmethod", ...signatureLines] : signatureLines;
		}
		case "go": {
			const written = parameters.map((parameter) => {
				const type = write(parameter.type);
				const pointer = optional(parameter) && !canBeNil(type);
				return `${camelCase(parameter.name)} ${pointer ? "*" : ""}${type},`;
			});
			const receiver =
				operation.isStatic || !operation.service
					? ""
					: `(${camelCase(operation.service)[0]} *${pascalCase(operation.service)}) `;
			return lines(
				`func ${receiver}${pascalCase(name)}`,
				written,
				"\t",
				result ? ` ${write(result)}` : "",
			);
		}
		case "rust": {
			const written = parameters.map((parameter) => {
				const type = write(parameter.type);
				return `${rustName(parameter.name)}: ${optional(parameter) ? `Option<${type}>` : type},`;
			});
			const tail = `${result ? ` -> ${write(result)}` : ""};`;
			const head = `pub fn ${rustName(name)}`;
			if (operation.isStatic) return lines(head, written, "    ", tail);
			if (written.length === 0) return [`${head}(&self)${tail}`];
			return lines(head, ["&self,", ...written], "    ", tail);
		}
		case "java": {
			const written = parameters.map((parameter, index) => {
				const type = write(parameter.type);
				const typed = optional(parameter) ? `@Nullable ${boxed(type)}` : type;
				return `${typed} ${camelCase(parameter.name)}${index < parameters.length - 1 ? "," : ""}`;
			});
			const head = `public ${operation.isStatic ? "static " : ""}${result ? write(result) : "void"} ${camelCase(name)}`;
			return lines(head, written, "    ", ";");
		}
	}
}

/**
 * A changed signature as a line diff of the before and the current one (TS33): the lines they
 * share are the same, the others removed or added. Either side may be missing (an added or a
 * removed method), which makes every line of the other added or removed.
 */
export function signatureDiff(
	before: readonly string[] | null,
	after: readonly string[] | null,
): DiffLine[] {
	const left = before ?? [];
	const right = after ?? [];
	// The longest common subsequence, by dynamic programming from the ends.
	const common: number[][] = Array.from({ length: left.length + 1 }, () =>
		Array.from({ length: right.length + 1 }, () => 0),
	);
	for (let row = left.length - 1; row >= 0; row--)
		for (let column = right.length - 1; column >= 0; column--)
			common[row]![column] =
				left[row] === right[column]
					? common[row + 1]![column + 1]! + 1
					: Math.max(common[row + 1]![column]!, common[row]![column + 1]!);
	const diff: DiffLine[] = [];
	const line = (mark: DiffLine["mark"], text: string): DiffLine => ({
		mark,
		text,
		details: [],
		breaksExistingClients: false,
		needsNewServer: false,
	});
	let row = 0;
	let column = 0;
	while (row < left.length || column < right.length) {
		if (row < left.length && column < right.length && left[row] === right[column]) {
			diff.push(line("same", right[column]!));
			row++;
			column++;
		} else if (
			row < left.length &&
			(column === right.length || common[row + 1]![column]! >= common[row]![column + 1]!)
		) {
			diff.push(line("removed", left[row]!));
			row++;
		} else {
			diff.push(line("added", right[column]!));
			column++;
		}
	}
	return diff;
}
