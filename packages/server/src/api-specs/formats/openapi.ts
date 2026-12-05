import { OPERATION_ANNOTATIONS, TAG_ANNOTATIONS, takeAnnotations } from "../annotations.js";
import { methodOf, type ConventionFacts, type ConventionOperation } from "../convention.js";
import type {
	ApiModel,
	Body,
	DescriptionNodes,
	Field,
	InterfaceType,
	Limits,
	Operation,
	ServiceKind,
	Shape,
	ShapeNode,
} from "../model.js";

/**
 * OpenAPI 3.0 and 3.1 to the neutral model (S10, S17–S21). The only file that
 * knows OpenAPI's structure. Pure: every file the spec names has been read
 * and parsed before `parseOpenApi` runs (`externalRefFiles` says which), so
 * a `$ref` is looked up, never fetched.
 *
 * Read: operations, tags, parameters, one request body, responses by status,
 * `deprecated`, `$ref`s within a file and across files, `allOf` (merged into
 * one object), `oneOf` and `anyOf` (alternatives), `nullable` and 3.1's
 * `"null"` type. Ignored with no diagnostic (S20): webhooks, callbacks,
 * links, security, `servers`. Not read: `readOnly` and `writeOnly` (a named
 * shape is stored once, for requests and responses alike),
 * `additionalProperties` (an object with no properties but
 * `additionalProperties` is `any`), and a body's own `example`. A `$ref` that
 * cannot be resolved, or one to a file that could not be read, is `any`.
 *
 * A code interface (`interfaceType` `code`, TS5–TS15) is the same OpenAPI read another way: an
 * operation is a method, its request body's fields and parameters its input, its first `2xx`
 * response its result and its other responses its errors, and a tag a service. Annotations
 * are taken out of tag and operation descriptions (`annotations.ts`). No `x-` key is read.
 */

/** The files of one spec, already parsed. Ids are opaque to the parser. */
export interface SpecFiles {
	/** The id of the file the spec starts in. */
	main: string;
	/** Each file read, by id: its parsed JSON or YAML value. */
	files: ReadonlyMap<string, unknown>;
	/** The id of the file a `$ref` written in file `from` names by `relative`. */
	resolve(from: string, relative: string): string;
}

/** Turns one description's Markdown into document nodes (S22). */
export type Describe = (markdown: string, fileId: string) => DescriptionNodes | null;

type Json = Record<string, unknown>;

const METHODS = ["get", "put", "post", "delete", "options", "head", "patch", "trace"] as const;
const PLACES = new Set(["path", "query", "header", "cookie"]);
/** Deeper than any real schema; past it a node is `any`, so a pathological file cannot overflow the stack. */
const MAX_DEPTH = 64;
/**
 * More shape nodes than a 5 MB spec holds. An `allOf` is merged in place, so schemas whose
 * `allOf`s repeat one another can expand without end; past this the spec is refused.
 */
const MAX_NODES = 100_000;
/** What a schema may hold beside an `allOf` of one `$ref` and still be that named shape. */
const ANNOTATIONS = new Set([
	"description",
	"title",
	"nullable",
	"deprecated",
	"default",
	"example",
	"examples",
	"readOnly",
	"writeOnly",
	"externalDocs",
]);

function onlyAnnotates(schema: Json): boolean {
	return Object.keys(schema).every((key) => ANNOTATIONS.has(key) || key.startsWith("x-"));
}

/**
 * The `$ref` an `allOf` stands for when everything else in it only annotates:
 * `allOf: [{ $ref }]` beside `nullable` or a description, which is how 3.0
 * says those of a `$ref`. Such a schema is the named shape, not a copy of it.
 */
function wrappedRef(schema: Json): string | undefined {
	const { allOf, ...rest } = schema;
	if (!Array.isArray(allOf) || !onlyAnnotates(rest)) return undefined;
	const structural = allOf.filter((member) => !(isRecord(member) && onlyAnnotates(member)));
	if (structural.length !== 1) return undefined;
	const [member] = structural;
	return isRecord(member) && typeof member.$ref === "string" && Object.keys(member).length === 1
		? member.$ref
		: undefined;
}

function isRecord(value: unknown): value is Json {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | null {
	return typeof value === "string" && value.trim() !== "" ? value : null;
}

/**
 * The file part of every `$ref` in `value` that points at another file, as
 * written (`./common.yaml` of `./common.yaml#/components/schemas/Error`).
 */
export function externalRefFiles(value: unknown): string[] {
	const found = new Set<string>();
	const stack: unknown[] = [value];
	while (stack.length > 0) {
		const current = stack.pop();
		if (Array.isArray(current)) stack.push(...current);
		else if (isRecord(current)) {
			const ref = current.$ref;
			if (typeof ref === "string" && !ref.startsWith("#")) {
				const file = ref.split("#")[0];
				if (file !== "" && !/^[a-z][a-z0-9+.-]*:/i.test(file)) found.add(file);
			}
			stack.push(...Object.values(current));
		}
	}
	return [...found];
}

function decodePointerSegment(segment: string): string {
	let decoded = segment;
	try {
		decoded = decodeURIComponent(segment);
	} catch {
		// Not percent-encoded; keep it as written.
	}
	return decoded.replace(/~1/g, "/").replace(/~0/g, "~");
}

/** A key as a segment of a `$ref`'s pointer, which `lookup` URI-decodes: `%` is escaped too. */
function encodePointerSegment(segment: string): string {
	return segment.replace(/%/g, "%25").replace(/~/g, "~0").replace(/\//g, "~1");
}

/** `ListPhotos` from `listPhotos`, `GetPhotosId` from `get /photos/{id}`. */
function pascal(value: string): string {
	return value
		.split(/[^A-Za-z0-9]+/)
		.filter(Boolean)
		.map((part) => part[0].toUpperCase() + part.slice(1))
		.join("");
}

function isJsonMediaType(mediaType: string): boolean {
	return /^application\/json\s*(;|$)/i.test(mediaType) || /[/+]json\s*(;|$)/i.test(mediaType);
}

/** The JSON media type of a body with several, else the first (S19). */
function chooseMediaType(content: Json): [string, Json] | null {
	const entries = Object.entries(content).filter((entry): entry is [string, Json] =>
		isRecord(entry[1]),
	);
	if (entries.length === 0) return null;
	return (
		entries.find(([mediaType]) => /^application\/json\s*(;|$)/i.test(mediaType)) ??
		entries.find(([mediaType]) => isJsonMediaType(mediaType)) ??
		entries[0]
	);
}

const NO_LIMITS: Limits = {
	minimum: null,
	maximum: null,
	exclusiveMinimum: false,
	exclusiveMaximum: false,
	minLength: null,
	maxLength: null,
	pattern: null,
};

function finiteNumber(value: unknown): number | null {
	return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function count(value: unknown): number | null {
	return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;
}

/** 3.0 writes `exclusiveMinimum: true` beside `minimum`; 3.1 writes the bound itself. */
function limitsOf(schema: Json): Limits {
	let minimum = finiteNumber(schema.minimum);
	let maximum = finiteNumber(schema.maximum);
	let exclusiveMinimum = schema.exclusiveMinimum === true && minimum !== null;
	let exclusiveMaximum = schema.exclusiveMaximum === true && maximum !== null;
	const exclusiveLow = finiteNumber(schema.exclusiveMinimum);
	if (exclusiveLow !== null && (minimum === null || exclusiveLow >= minimum)) {
		minimum = exclusiveLow;
		exclusiveMinimum = true;
	}
	const exclusiveHigh = finiteNumber(schema.exclusiveMaximum);
	if (exclusiveHigh !== null && (maximum === null || exclusiveHigh <= maximum)) {
		maximum = exclusiveHigh;
		exclusiveMaximum = true;
	}
	return {
		...NO_LIMITS,
		minimum,
		maximum,
		exclusiveMinimum,
		exclusiveMaximum,
		minLength: count(schema.minLength),
		maxLength: count(schema.maxLength),
		pattern: typeof schema.pattern === "string" ? schema.pattern : null,
	};
}

function typeList(schema: Json): string[] {
	if (typeof schema.type === "string") return [schema.type];
	if (Array.isArray(schema.type)) return schema.type.filter((type) => typeof type === "string");
	return [];
}

function isNullSchema(schema: unknown): boolean {
	if (!isRecord(schema)) return false;
	const types = typeList(schema);
	if (types.length > 0) return types.every((type) => type === "null");
	return (
		Array.isArray(schema.enum) &&
		schema.enum.length > 0 &&
		schema.enum.every((value) => value === null)
	);
}

function firstExample(holder: Json): unknown {
	if (holder.example !== undefined) return holder.example;
	if (Array.isArray(holder.examples)) return holder.examples[0];
	if (isRecord(holder.examples)) {
		const first = Object.values(holder.examples)[0];
		if (isRecord(first) && first.value !== undefined) return first.value;
	}
	return undefined;
}

class OpenApiReader {
	readonly shapes: Record<string, ShapeNode> = {};
	private readonly nameByRef = new Map<string, string>();
	private readonly usedNames = new Set<string>();
	/** Named shapes not yet converted: each is converted on its own, never inside the shape that names it. */
	private readonly pending: { name: string; value: Json; fileId: string }[] = [];
	private nodes = 0;

	constructor(
		private readonly spec: SpecFiles,
		private readonly describe: Describe,
	) {}

	description(value: unknown, fileId: string): DescriptionNodes | null {
		const markdown = text(value);
		return markdown === null ? null : this.describe(markdown, fileId);
	}

	/** Split a `$ref` into the file it names and the JSON pointer in it. */
	private target(ref: string, fileId: string): { fileId: string; pointer: string } {
		const hash = ref.indexOf("#");
		const filePart = hash === -1 ? ref : ref.slice(0, hash);
		const pointer = hash === -1 ? "" : ref.slice(hash + 1);
		return {
			fileId: filePart === "" ? fileId : this.spec.resolve(fileId, filePart),
			pointer,
		};
	}

	private lookup(fileId: string, pointer: string): unknown {
		let current = this.spec.files.get(fileId);
		for (const segment of pointer.split("/").slice(1)) {
			const key = decodePointerSegment(segment);
			if (Array.isArray(current)) current = current[Number(key)];
			else if (isRecord(current)) current = current[key];
			else return undefined;
		}
		return current;
	}

	/**
	 * Follow `$ref`s from `value` to the object they end at, with the file it
	 * is in. Undefined for a broken or circular chain.
	 */
	deref(value: unknown, fileId: string): { value: Json; fileId: string } | undefined {
		let current = value;
		let currentFile = fileId;
		for (let hops = 0; hops < MAX_DEPTH; hops++) {
			if (!isRecord(current)) return undefined;
			if (typeof current.$ref !== "string") return { value: current, fileId: currentFile };
			const { fileId: nextFile, pointer } = this.target(current.$ref, currentFile);
			current = this.lookup(nextFile, pointer);
			currentFile = nextFile;
		}
		return undefined;
	}

	/** The shape name a `$ref` gets: the last pointer segment, or the file's name; numbered on a clash. */
	private nameFor(fileId: string, pointer: string): string {
		const segments = pointer.split("/").filter(Boolean);
		const last = segments.length > 0 ? decodePointerSegment(segments[segments.length - 1]) : "";
		const base =
			last !== "" ? last : (fileId.split(/[\\/]/).pop() ?? "Shape").replace(/\.[^.]*$/, "");
		let name = base;
		for (let suffix = 2; this.usedNames.has(name); suffix++) name = `${base}${suffix}`;
		this.usedNames.add(name);
		return name;
	}

	/**
	 * A `$ref`ed schema is a named shape, converted once; a recursive one ends at its name.
	 * It is converted later (`convertNamed`), so however long a chain of shapes naming one
	 * another is, none is nested deep enough to be cut off at `MAX_DEPTH`.
	 */
	named(ref: string, fileId: string): ShapeNode {
		const { fileId: targetFile, pointer } = this.target(ref, fileId);
		const key = `${targetFile}#${pointer}`;
		const known = this.nameByRef.get(key);
		if (known !== undefined) return { kind: "named", name: known };
		const value = this.lookup(targetFile, pointer);
		if (!isRecord(value)) return { kind: "any" };
		const name = this.nameFor(targetFile, pointer);
		this.nameByRef.set(key, name);
		this.shapes[name] = { kind: "any" };
		this.pending.push({ name, value, fileId: targetFile });
		return { kind: "named", name };
	}

	/** Convert every named shape met so far, and those they name in turn. */
	convertNamed(): void {
		for (let next = this.pending.shift(); next !== undefined; next = this.pending.shift())
			this.shapes[next.name] = this.node(next.value, next.fileId);
	}

	/** Whether a schema allows null: 3.0's `nullable`, 3.1's `"null"` type, a null alternative or enum value. */
	nullable(schema: unknown, fileId: string, depth = 0): boolean {
		if (depth > MAX_DEPTH || !isRecord(schema)) return false;
		if (schema.nullable === true) return true;
		if (typeList(schema).includes("null")) return true;
		if (Array.isArray(schema.enum) && schema.enum.includes(null)) return true;
		const alternatives = Array.isArray(schema.oneOf)
			? schema.oneOf
			: Array.isArray(schema.anyOf)
				? schema.anyOf
				: [];
		if (alternatives.some((member) => isNullSchema(this.deref(member, fileId)?.value))) return true;
		if (Array.isArray(schema.allOf) && schema.allOf.length === 1)
			return this.nullable(schema.allOf[0], fileId, depth + 1);
		if (typeof schema.$ref === "string") {
			const resolved = this.deref(schema, fileId);
			return resolved ? this.nullable(resolved.value, resolved.fileId, depth + 1) : false;
		}
		return false;
	}

	node(schema: unknown, fileId: string, depth = 0): ShapeNode {
		if (depth > MAX_DEPTH || !isRecord(schema)) return { kind: "any" };
		this.nodes += 1;
		if (this.nodes > MAX_NODES)
			throw new Error(
				`its schemas expand to more than ${MAX_NODES} shapes (an allOf that repeats itself?)`,
			);
		if (typeof schema.$ref === "string") return this.named(schema.$ref, fileId);
		const wrapped = wrappedRef(schema);
		if (wrapped !== undefined) return this.named(wrapped, fileId);
		if (Array.isArray(schema.allOf) && schema.allOf.length > 0)
			return this.mergeAllOf(schema, fileId, depth);
		const alternatives = Array.isArray(schema.oneOf)
			? schema.oneOf
			: Array.isArray(schema.anyOf)
				? schema.anyOf
				: undefined;
		if (alternatives !== undefined) {
			const members = alternatives
				.filter((member) => !isNullSchema(this.deref(member, fileId)?.value))
				.map((member) => this.node(member, fileId, depth + 1));
			if (members.length === 0) return { kind: "any" };
			return members.length === 1 ? members[0] : { kind: "alternatives", of: members };
		}
		const types = typeList(schema).filter((type) => type !== "null");
		if (types.length > 1) {
			return {
				kind: "alternatives",
				of: types.map((type) => this.nodeOfType(type, schema, fileId, depth)),
			};
		}
		return this.nodeOfType(types[0] ?? inferType(schema), schema, fileId, depth);
	}

	private nodeOfType(
		type: string | undefined,
		schema: Json,
		fileId: string,
		depth: number,
	): ShapeNode {
		switch (type) {
			case "object": {
				if (!isRecord(schema.properties) && schema.additionalProperties !== undefined)
					return { kind: "any" };
				return {
					kind: "object",
					fields: this.fields(
						isRecord(schema.properties) ? schema.properties : {},
						new Set(requiredOf(schema)),
						fileId,
						depth,
					),
				};
			}
			case "array":
				return { kind: "array", items: this.node(schema.items, fileId, depth + 1) };
			case "string":
			case "integer":
			case "number":
			case "boolean": {
				const values = allowedValues(schema);
				return {
					kind: "scalar",
					type,
					format: typeof schema.format === "string" ? schema.format : null,
					values,
					limits: limitsOf(schema),
				};
			}
			default:
				return { kind: "any" };
		}
	}

	private fields(
		properties: Json,
		required: ReadonlySet<string>,
		fileId: string,
		depth: number,
	): Field[] {
		return Object.entries(properties).map(([name, property]) =>
			this.field(name, property, required.has(name), fileId, depth),
		);
	}

	field(name: string, property: unknown, required: boolean, fileId: string, depth: number): Field {
		const own = isRecord(property) ? property : {};
		const resolved = this.deref(property, fileId);
		const target = resolved?.value ?? {};
		const field: Field = {
			name,
			required,
			nullable: this.nullable(property, fileId),
			deprecated: own.deprecated === true || target.deprecated === true,
			place: null,
			description: this.description(
				own.description ?? target.description,
				own.description !== undefined ? fileId : (resolved?.fileId ?? fileId),
			),
			node: this.node(property, fileId, depth + 1),
		};
		const defaultValue = own.default ?? target.default;
		if (defaultValue !== undefined) field.defaultValue = defaultValue;
		const example = firstExample(own) ?? firstExample(target);
		if (example !== undefined) field.example = example;
		return field;
	}

	/** `allOf` merged into one object (S18): every member's properties, the union of their `required`. */
	private mergeAllOf(schema: Json, fileId: string, depth: number): ShapeNode {
		const properties = new Map<string, { schema: unknown; fileId: string }>();
		const required = new Set<string>();
		const others: { schema: unknown; fileId: string }[] = [];
		const seen = new Set<unknown>();

		const visit = (member: unknown, memberFile: string, level: number) => {
			const resolved = this.deref(member, memberFile);
			if (!resolved || seen.has(resolved.value) || level > MAX_DEPTH) return;
			seen.add(resolved.value);
			const { value, fileId: valueFile } = resolved;
			const { allOf, ...rest } = value;
			if (Array.isArray(allOf)) for (const part of allOf) visit(part, valueFile, level + 1);
			const restProperties = isRecord(rest.properties) ? rest.properties : undefined;
			if (restProperties !== undefined || typeList(rest).includes("object")) {
				for (const [name, property] of Object.entries(restProperties ?? {}))
					properties.set(name, { schema: property, fileId: valueFile });
				for (const name of requiredOf(rest)) required.add(name);
			} else if (!Array.isArray(allOf)) {
				others.push({ schema: member, fileId: memberFile });
			} else {
				for (const name of requiredOf(rest)) required.add(name);
			}
		};
		visit(schema, fileId, 0);

		if (properties.size === 0 && others.length > 0)
			return this.node(others[0].schema, others[0].fileId, depth + 1);
		return {
			kind: "object",
			fields: [...properties].map(([name, property]) =>
				this.field(name, property.schema, required.has(name), property.fileId, depth),
			),
		};
	}
}

function requiredOf(schema: Json): string[] {
	return Array.isArray(schema.required)
		? schema.required.filter((name): name is string => typeof name === "string")
		: [];
}

function allowedValues(schema: Json): (string | number)[] | null {
	const raw = Array.isArray(schema.enum)
		? schema.enum
		: schema.const !== undefined
			? [schema.const]
			: null;
	if (raw === null) return null;
	const values = raw.filter(
		(value): value is string | number => typeof value === "string" || typeof value === "number",
	);
	return values.length > 0 ? values : null;
}

function inferType(schema: Json): string | undefined {
	if (isRecord(schema.properties)) return "object";
	if (schema.items !== undefined) return "array";
	const values = Array.isArray(schema.enum)
		? schema.enum
		: schema.const !== undefined
			? [schema.const]
			: [];
	const first = values.find((value) => value !== null);
	if (typeof first === "string") return "string";
	if (typeof first === "boolean") return "boolean";
	if (typeof first === "number") return Number.isInteger(first) ? "integer" : "number";
	return undefined;
}

/** The base of an operation's generated shape names: its `operationId`, or its method and path. */
function baseName(operation: Json, method: string, path: string): string {
	const fromId = typeof operation.operationId === "string" ? pascal(operation.operationId) : "";
	return fromId !== "" ? fromId : pascal(`${method} ${path}`) || "Operation";
}

/** A body's shape: named after its schema when that is one `$ref`, else `fallbackName`. */
function bodyOf(
	reader: OpenApiReader,
	content: unknown,
	fileId: string,
	fallbackName: string,
): Body | null {
	if (!isRecord(content)) return null;
	const chosen = chooseMediaType(content);
	if (chosen === null) return null;
	const [mediaType, media] = chosen;
	const root = reader.node(media.schema, fileId);
	const shape: Shape = { name: root.kind === "named" ? root.name : fallbackName, root };
	return { mediaType, shape };
}

function parametersOf(
	reader: OpenApiReader,
	pathParameters: unknown,
	operationParameters: unknown,
	fileId: string,
	name: string,
): Shape | null {
	const byKey = new Map<string, { value: Json; fileId: string }>();
	for (const list of [pathParameters, operationParameters]) {
		if (!Array.isArray(list)) continue;
		for (const entry of list) {
			const resolved = reader.deref(entry, fileId);
			if (!resolved || typeof resolved.value.name !== "string") continue;
			const place = String(resolved.value.in);
			if (!PLACES.has(place)) continue;
			byKey.set(`${place}:${resolved.value.name}`, resolved);
		}
	}
	if (byKey.size === 0) return null;
	const fields = [...byKey.values()].map(({ value, fileId: parameterFile }): Field => {
		const place = value.in as NonNullable<Field["place"]>;
		const media = isRecord(value.content) ? chooseMediaType(value.content)?.[1] : undefined;
		const schema = value.schema ?? media?.schema;
		const field = reader.field(
			value.name as string,
			schema,
			place === "path" || value.required === true,
			parameterFile,
			0,
		);
		field.place = place;
		field.deprecated = field.deprecated || value.deprecated === true;
		const description = reader.description(value.description, parameterFile);
		if (description !== null) field.description = description;
		const example = firstExample(value) ?? (media ? firstExample(media) : undefined);
		if (example !== undefined) field.example = example;
		return field;
	});
	return { name, root: { kind: "object", fields } };
}

function responseName(base: string, status: string, firstSuccess: boolean): string {
	return firstSuccess ? `${base}Response` : `${base}Response${pascal(status)}`;
}

function operationOf(
	reader: OpenApiReader,
	method: string,
	path: string,
	operation: Json,
	pathItem: Json,
	fileId: string,
): Operation {
	const base = baseName(operation, method, path);
	const requestBody = reader.deref(operation.requestBody, fileId);
	const responses: Operation["responses"] = [];
	let successNamed = false;
	if (isRecord(operation.responses)) {
		for (const [status, entry] of Object.entries(operation.responses)) {
			const resolved = reader.deref(entry, fileId);
			if (!resolved) continue;
			const firstSuccess = !successNamed && /^2/.test(status);
			if (firstSuccess) successNamed = true;
			responses.push({
				status,
				label: null,
				description: reader.description(resolved.value.description, resolved.fileId),
				body: bodyOf(
					reader,
					resolved.value.content,
					resolved.fileId,
					responseName(base, status, firstSuccess),
				),
			});
		}
	}
	return {
		key: `${method.toUpperCase()} ${path}`,
		method: method.toUpperCase(),
		path,
		name: null,
		service: null,
		isStatic: false,
		summary: text(operation.summary)?.trim() ?? null,
		description: reader.description(operation.description, fileId),
		tags: tagsOf(operation),
		deprecated: operation.deprecated === true,
		parameters: parametersOf(
			reader,
			pathItem.parameters,
			operation.parameters,
			fileId,
			`${base}Params`,
		),
		request: requestBody
			? bodyOf(reader, requestBody.value.content, requestBody.fileId, `${base}Request`)
			: null,
		responses,
	};
}

function tagsOf(operation: Json): string[] {
	return Array.isArray(operation.tags)
		? operation.tags.filter((tag): tag is string => typeof tag === "string")
		: [];
}

/** A method's input (TS7): its request body's fields, then its parameters, none with a place (TS34). */
function inputOf(
	reader: OpenApiReader,
	operation: Json,
	pathItem: Json,
	fileId: string,
	name: string,
): Shape | null {
	const requestBody = reader.deref(operation.requestBody, fileId);
	const content =
		requestBody && isRecord(requestBody.value.content) ? requestBody.value.content : {};
	const media = chooseMediaType(content)?.[1];
	const bodyFile = requestBody?.fileId ?? fileId;
	const parameters = parametersOf(reader, pathItem.parameters, operation.parameters, fileId, name);
	if (parameters === null) {
		if (media === undefined) return null;
		// The body alone: a `$ref` keeps its name, so the diff compares that shape once.
		const root = reader.node(media.schema, bodyFile);
		return { name: root.kind === "named" ? root.name : name, root };
	}
	const fields: Field[] = [];
	if (media !== undefined) {
		const resolved = reader.deref(media.schema, bodyFile);
		const node = resolved ? reader.node(resolved.value, resolved.fileId) : { kind: "any" as const };
		// A body that is no object is one parameter, `input`.
		if (node.kind === "object") fields.push(...node.fields);
		else fields.push(reader.field("input", media.schema, true, bodyFile, 0));
	}
	const root = parameters.root;
	if (root.kind === "object")
		fields.push(...root.fields.map((field): Field => ({ ...field, place: null })));
	return { name, root: { kind: "object", fields } };
}

/** `base`, or `base~2`, `base~3`, … when it is taken; the result is then taken too. */
function unique(base: string, taken: Set<string>): string {
	let name = base;
	for (let suffix = 2; taken.has(name); suffix++) name = `${base}~${suffix}`;
	taken.add(name);
	return name;
}

/**
 * The `default` response's errors (TS9): one per alternative of its schema's top-level `oneOf`,
 * else its one schema, each keyed `default:<its type's name>`. With no body it is one error with
 * no type, keyed `default`.
 */
function errorsOf(
	reader: OpenApiReader,
	content: unknown,
	fileId: string,
	base: string,
	description: DescriptionNodes | null,
	statuses: Set<string>,
): Operation["responses"] {
	const chosen = isRecord(content) ? chooseMediaType(content) : null;
	const schema = chosen?.[1].schema;
	const alternatives = isRecord(schema) && Array.isArray(schema.oneOf) ? schema.oneOf : [schema];
	const members = alternatives.filter(
		(member) => member !== undefined && !isNullSchema(reader.deref(member, fileId)?.value),
	);
	if (chosen === null || members.length === 0)
		return [{ status: unique("default", statuses), label: null, description, body: null }];
	return members.map((member, index) => {
		const root = reader.node(member, fileId);
		const name =
			root.kind === "named" ? root.name : `${base}Error${members.length === 1 ? "" : index + 1}`;
		return {
			status: unique(`default:${name}`, statuses),
			label: name,
			description,
			body: { mediaType: chosen[0], shape: { name, root } },
		};
	});
}

/** An operation of a code interface, read as a method (TS6–TS9, TS13, TS15, TS36). */
function methodOperationOf(
	reader: OpenApiReader,
	method: string,
	path: string,
	operation: Json,
	pathItem: Json,
	fileId: string,
): { operation: Operation; facts: ConventionOperation } {
	const tags = tagsOf(operation);
	const operationId = text(operation.operationId);
	const fit = operationId === null ? null : methodOf(operationId, tags);
	const label = operationId ?? `${method.toUpperCase()} ${path}`;
	const base =
		(fit && pascal(fit.service) + pascal(fit.method)) || baseName(operation, method, path);
	const annotated = takeAnnotations(text(operation.description) ?? "", OPERATION_ANNOTATIONS);

	const results: Operation["responses"] = [];
	const thrown: Operation["responses"] = [];
	const others: Operation["responses"] = [];
	const statuses = new Set<string>();
	if (isRecord(operation.responses)) {
		for (const [status, entry] of Object.entries(operation.responses)) {
			const resolved = reader.deref(entry, fileId);
			if (!resolved) continue;
			const description = reader.description(resolved.value.description, resolved.fileId);
			const content = resolved.value.content;
			if (status === "default") {
				thrown.push(...errorsOf(reader, content, resolved.fileId, base, description, statuses));
				continue;
			}
			const success = /^2/.test(status);
			const fallback = success
				? `${base}Result${results.length === 0 ? "" : pascal(status)}`
				: `${base}Error${pascal(status)}`;
			const body = bodyOf(reader, content, resolved.fileId, fallback);
			(success ? results : others).push({
				status: unique(status, statuses),
				label: body?.shape.name ?? null,
				description,
				body,
			});
		}
	}

	return {
		operation: {
			key: `${method.toUpperCase()} ${path}`,
			method: method.toUpperCase(),
			path,
			name: fit?.method ?? label,
			service: fit?.service ?? null,
			isStatic: annotated.annotations.includes("static"),
			summary: text(operation.summary)?.trim() ?? null,
			description: reader.description(annotated.text, fileId),
			tags,
			deprecated: operation.deprecated === true,
			parameters: inputOf(reader, operation, pathItem, fileId, `${base}Input`),
			request: null,
			// The result, then the `default` response's errors, then the other responses (TS8, TS9).
			responses: [...results, ...thrown, ...others],
		},
		facts: {
			label,
			operationId,
			method: method.toUpperCase(),
			tags,
			declaresParameters: [pathItem.parameters, operation.parameters].some(
				(list) => Array.isArray(list) && list.length > 0,
			),
			statuses: isRecord(operation.responses) ? Object.keys(operation.responses) : [],
		},
	};
}

/** What reading a spec gives: its model, and for a code interface what the convention check reads. */
interface ParsedSpec {
	model: ApiModel;
	/** Null in `http`. */
	convention: ConventionFacts | null;
}

/** Read a detected OpenAPI 3.0 or 3.1 document (`detectFormat`) into the neutral model. */
export function parseOpenApi(
	spec: SpecFiles,
	describe: Describe,
	interfaceType: InterfaceType,
): ParsedSpec {
	const code = interfaceType === "code";
	const reader = new OpenApiReader(spec, describe);
	const root = spec.files.get(spec.main);
	const document = isRecord(root) ? root : {};
	const info = isRecord(document.info) ? document.info : {};

	// The declared types are named first, so each keeps the name the spec gives it, ahead of a
	// shape of the same name in another file, and is in the model even when nothing uses it.
	const components = isRecord(document.components) ? document.components : {};
	const declared = isRecord(components.schemas) ? components.schemas : {};
	const typeNames: { name: string; schema: Json }[] = [];
	for (const [key, schema] of Object.entries(declared)) {
		if (!isRecord(schema)) continue;
		const node = reader.named(`#/components/schemas/${encodePointerSegment(key)}`, spec.main);
		if (node.kind === "named") typeNames.push({ name: node.name, schema });
	}

	const operations: Operation[] = [];
	const operationFacts: ConventionOperation[] = [];
	if (isRecord(document.paths)) {
		for (const [path, entry] of Object.entries(document.paths)) {
			const pathItem = reader.deref(entry, spec.main);
			if (!pathItem) continue;
			for (const method of METHODS) {
				const operation = pathItem.value[method];
				if (!isRecord(operation)) continue;
				if (!code) {
					operations.push(
						operationOf(reader, method, path, operation, pathItem.value, pathItem.fileId),
					);
					continue;
				}
				const read = methodOperationOf(
					reader,
					method,
					path,
					operation,
					pathItem.value,
					pathItem.fileId,
				);
				operations.push(read.operation);
				operationFacts.push(read.facts);
			}
		}
	}

	const tags: ApiModel["tags"] = [];
	const tagKinds: ConventionFacts["tags"][number][] = [];
	const tagNames = new Set<string>();
	if (Array.isArray(document.tags)) {
		for (const tag of document.tags) {
			if (!isRecord(tag) || typeof tag.name !== "string" || tagNames.has(tag.name)) continue;
			tagNames.add(tag.name);
			if (!code) {
				tags.push({
					name: tag.name,
					description: reader.description(tag.description, spec.main),
					kind: null,
				});
				continue;
			}
			// The first kind annotation is the service's kind (TS11, TS12).
			const annotated = takeAnnotations(text(tag.description) ?? "", TAG_ANNOTATIONS);
			tags.push({
				name: tag.name,
				description: reader.description(annotated.text, spec.main),
				kind: (annotated.annotations[0] as ServiceKind | undefined) ?? null,
			});
			tagKinds.push({ name: tag.name, kinds: annotated.annotations });
		}
	}
	for (const operation of operations) {
		for (const tag of operation.tags) {
			if (tagNames.has(tag)) continue;
			tagNames.add(tag);
			tags.push({ name: tag, description: null, kind: null });
		}
	}

	reader.convertNamed();
	// Described last, so the descriptions read before keep the ids they had.
	const types = typeNames.map(({ name, schema }) => ({
		name,
		description: reader.description(schema.description, spec.main),
	}));

	return {
		model: {
			format: "openapi",
			interfaceType,
			title: text(info.title)?.trim() ?? "Untitled API",
			version: info.version === undefined ? "" : String(info.version),
			description: reader.description(info.description, spec.main),
			tags,
			operations,
			shapes: reader.shapes,
			types,
		},
		convention: code ? { operations: operationFacts, tags: tagKinds } : null,
	};
}
