import { parse as parseYaml } from "yaml";

/** The formats a spec may be written in. Only OpenAPI today (S8); `format` and the model leave room for more. */
type SpecFormat = "openapi";

export type ParsedSpecFile =
	{ kind: "ok"; value: unknown } | { kind: "unparseable"; message: string };

/**
 * Parse a spec file's text as JSON or YAML. Text that starts with `{` or `[`
 * is read as JSON first (fast for large files), and as YAML when that fails:
 * YAML reads most JSON too. YAML aliases are capped, so a file of nested
 * aliases cannot expand without bound, and a value that holds itself is refused.
 */
export function parseSpecText(text: string): ParsedSpecFile {
	const trimmed = text.trimStart();
	if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
		try {
			return { kind: "ok", value: JSON.parse(trimmed) };
		} catch {
			// Fall through to YAML, which also reports where the text goes wrong.
		}
	}
	let value: unknown;
	try {
		value = parseYaml(text, { maxAliasCount: 100, uniqueKeys: false });
	} catch (error) {
		const reason = error instanceof Error ? error.message.split("\n")[0] : String(error);
		return { kind: "unparseable", message: `it is neither JSON nor YAML (${reason})` };
	}
	if (holdsItself(value))
		return { kind: "unparseable", message: "a YAML alias in it holds itself" };
	return { kind: "ok", value };
}

/**
 * Whether a parsed value holds itself. YAML reads an alias inside its own
 * anchor (`a: &a { b: *a }`) as an object that is its own child, which no walk
 * of the value would ever finish. A value two aliases share is not a cycle.
 */
function holdsItself(root: unknown): boolean {
	const open = new Set<object>();
	const closed = new Set<object>();
	const stack: { value: unknown; leaving: boolean }[] = [{ value: root, leaving: false }];
	while (stack.length > 0) {
		const { value, leaving } = stack.pop() as { value: unknown; leaving: boolean };
		if (typeof value !== "object" || value === null) continue;
		if (leaving) {
			open.delete(value);
			closed.add(value);
			continue;
		}
		if (closed.has(value)) continue;
		if (open.has(value)) return true;
		open.add(value);
		stack.push({ value, leaving: true });
		for (const child of Object.values(value)) stack.push({ value: child, leaving: false });
	}
	return false;
}

export type DetectedFormat =
	| { kind: "ok"; format: SpecFormat; version: string }
	| { kind: "unsupported"; message: string }
	| { kind: "unparseable"; message: string };

/** The OpenAPI versions the server reads (S10). */
const READ_OPENAPI_VERSION = /^3\.[01](\.\d+)?$/;

/**
 * Which format a parsed file is (S8). OpenAPI 3.0 and 3.1 are read; Swagger
 * 2.0 and any other OpenAPI version are a format the server does not read
 * (`unsupported`); a value that names no format is not a spec at all
 * (`unparseable`). The block's `format` prop can only say `openapi` today,
 * so it changes nothing here yet.
 */
export function detectFormat(value: unknown): DetectedFormat {
	if (typeof value !== "object" || value === null || Array.isArray(value)) {
		return { kind: "unparseable", message: "it is not an OpenAPI document (not an object)" };
	}
	const record = value as Record<string, unknown>;
	if (record.swagger !== undefined) {
		return {
			kind: "unsupported",
			message: `it is Swagger ${String(record.swagger)}; only OpenAPI 3.0 and 3.1 are read. Convert it to OpenAPI 3 (for example with swagger2openapi)`,
		};
	}
	if (record.openapi === undefined) {
		return {
			kind: "unparseable",
			message: "it is not an OpenAPI document (it has no `openapi` version)",
		};
	}
	const version = String(record.openapi);
	if (!READ_OPENAPI_VERSION.test(version)) {
		return {
			kind: "unsupported",
			message: `it is OpenAPI ${version}; only OpenAPI 3.0 and 3.1 are read`,
		};
	}
	return { kind: "ok", format: "openapi", version };
}
