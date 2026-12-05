import { z } from "zod";
import { blockNodeSchema } from "../document/schema.js";

/**
 * The format-neutral model of a spec (S21), the differences between two of
 * them and `getApiExplorer`'s answer. Nothing after a format parser
 * (`formats/`) reads a spec's own structure: the diff, the compatibility
 * table and the clients read only these. The web client and the app
 * `import type` from this file.
 */

/**
 * A description, parsed with the document parser under the document rules,
 * builtins dropped (S22). Every node id starts with `~api-`, which no id the
 * document's own parse gives can, so none is a link target or collides with
 * one of the document's.
 */
const descriptionNodesSchema = z.array(blockNodeSchema);
export type DescriptionNodes = z.infer<typeof descriptionNodesSchema>;

/**
 * A scalar's limits. Every key is always present; a limit the spec does not
 * give is `null`. `exclusiveMinimum` and `exclusiveMaximum` say whether
 * `minimum` and `maximum` are themselves excluded (OpenAPI 3.1's numeric
 * `exclusiveMinimum: 5` becomes `minimum: 5, exclusiveMinimum: true`), and are
 * false when there is no such bound. `minLength`, `maxLength` and `pattern`
 * concern strings. An array's `minItems` and `maxItems` and a number's
 * `multipleOf` are not read.
 */
const limitsSchema = z.object({
	minimum: z.number().nullable(),
	maximum: z.number().nullable(),
	exclusiveMinimum: z.boolean(),
	exclusiveMaximum: z.boolean(),
	minLength: z.number().int().nonnegative().nullable(),
	maxLength: z.number().int().nonnegative().nullable(),
	pattern: z.string().nullable(),
});
export type Limits = z.infer<typeof limitsSchema>;

export type ShapeNode =
	| { kind: "object"; fields: Field[] }
	| { kind: "array"; items: ShapeNode }
	| {
			kind: "scalar";
			type: "string" | "integer" | "number" | "boolean";
			format: string | null;
			/** The allowed values (`enum`, or a lone `const`); null when any value of the type is allowed. */
			values: (string | number)[] | null;
			limits: Limits;
	  }
	/** `oneOf` or `anyOf` (S18). */
	| { kind: "alternatives"; of: ShapeNode[] }
	/** A shape stored once in `ApiModel.shapes` under `name`: a `$ref`ed schema. */
	| { kind: "named"; name: string }
	/** A schema that says nothing about its value, or one the server cannot read. */
	| { kind: "any" };

export interface Field {
	name: string;
	required: boolean;
	nullable: boolean;
	deprecated: boolean;
	/** Parameters only; null for a body's field. */
	place: "path" | "query" | "header" | "cookie" | null;
	description: DescriptionNodes | null;
	/** The spec's `default`; absent (undefined, so left out of the JSON) when it gives none. */
	defaultValue?: unknown;
	/** The spec's `example` (or first of `examples`); absent when it gives none. */
	example?: unknown;
	node: ShapeNode;
}

const placeSchema = z.enum(["path", "query", "header", "cookie"]);

const shapeNodeSchema: z.ZodType<ShapeNode> = z.lazy(() =>
	z.union([
		z.object({ kind: z.literal("object"), fields: z.array(fieldSchema) }),
		z.object({ kind: z.literal("array"), items: shapeNodeSchema }),
		z.object({
			kind: z.literal("scalar"),
			type: z.enum(["string", "integer", "number", "boolean"]),
			format: z.string().nullable(),
			values: z.array(z.union([z.string(), z.number()])).nullable(),
			limits: limitsSchema,
		}),
		z.object({ kind: z.literal("alternatives"), of: z.array(shapeNodeSchema) }),
		z.object({ kind: z.literal("named"), name: z.string() }),
		z.object({ kind: z.literal("any") }),
	]),
);

const fieldSchema: z.ZodType<Field> = z.object({
	name: z.string(),
	required: z.boolean(),
	nullable: z.boolean(),
	deprecated: z.boolean(),
	place: placeSchema.nullable(),
	description: descriptionNodesSchema.nullable(),
	defaultValue: z.unknown().optional(),
	example: z.unknown().optional(),
	get node() {
		return shapeNodeSchema;
	},
});

/**
 * One part of an operation's data. `name` is the interface's name in Code:
 * the named shape's name when the part is one `$ref`, else made from the
 * operation (its `operationId`, or its method and path) and the part:
 * `ListPhotosParams`, `UploadPhotoRequest`, `ListPhotosResponse` (2xx),
 * `ListPhotosResponse404`.
 */
const shapeSchema = z.object({
	name: z.string(),
	root: shapeNodeSchema,
});
export type Shape = z.infer<typeof shapeSchema>;

const bodySchema = z.object({
	mediaType: z.string(),
	shape: shapeSchema,
});
export type Body = z.infer<typeof bodySchema>;

const responseSchema = z.object({
	/**
	 * As the spec writes it: `200`, `4XX`, `default`. In `code` each error of the `default`
	 * response is a response of its own (TS9), keyed `default:<label>` (`default:InviteError`),
	 * so a difference's `response:<status>` part still names one row.
	 */
	status: z.string(),
	/**
	 * `code` only, null in `http`: the name of the type the response carries (its body's shape
	 * name: `Invite`, `InviteError`, or a generated `InviteServiceInviteResult`); null for a
	 * response with no body.
	 */
	label: z.string().nullable(),
	description: descriptionNodesSchema.nullable(),
	body: bodySchema.nullable(),
});

const operationSchema = z.object({
	/** `GET /photos`: the method (upper case) and path, which is the operation's identity (S27). */
	key: z.string(),
	/** Upper case: `GET`, `POST`, … */
	method: z.string(),
	path: z.string(),
	/**
	 * `code` only, null in `http`: the method's name, `invite` of `InviteService.invite` (TS6).
	 * An operation that does not follow the convention is named by its `operationId`, or by its
	 * method and path when it has none (TS15).
	 */
	name: z.string().nullable(),
	/** `code` only: the service the method belongs to (TS6); null in `http` and when it does not follow the convention. */
	service: z.string().nullable(),
	/** `code` only: whether the description has the `@static` annotation (TS13); false in `http`. */
	isStatic: z.boolean(),
	summary: z.string().nullable(),
	description: descriptionNodesSchema.nullable(),
	tags: z.array(z.string()),
	deprecated: z.boolean(),
	/**
	 * Path, query, header and cookie parameters as one object shape whose fields carry a `place`.
	 * In `code` this is the method's input (TS7): the JSON request body's object, then any
	 * `parameters`, named `<Service><Method>Input`, every field's `place` null.
	 */
	parameters: shapeSchema.nullable(),
	/** Always null in `code`: the request body is part of `parameters`. */
	request: bodySchema.nullable(),
	/** In the spec's order. */
	responses: z.array(responseSchema),
});
export type Operation = z.infer<typeof operationSchema>;

/** What a service is, from its tag's annotation (TS11). */
const serviceKindSchema = z.enum(["class", "interface", "trait", "protocol", "abstract", "struct"]);
export type ServiceKind = z.infer<typeof serviceKindSchema>;
export const SERVICE_KINDS: readonly ServiceKind[] = serviceKindSchema.options;

/** What a spec describes, as its block's `interfaceType` prop says: an HTTP API or a code interface. */
const interfaceTypeSchema = z.enum(["http", "code"]);
export type InterfaceType = z.infer<typeof interfaceTypeSchema>;

const apiModelSchema = z.object({
	format: z.literal("openapi"),
	/** The block's `interfaceType`; a before spec is read with the spec's. */
	interfaceType: interfaceTypeSchema,
	title: z.string(),
	version: z.string(),
	description: descriptionNodesSchema.nullable(),
	/** In `code` a tag is a service, and `kind` what it is (TS11); null in `http`. */
	tags: z.array(
		z.object({
			name: z.string(),
			description: descriptionNodesSchema.nullable(),
			kind: serviceKindSchema.nullable(),
		}),
	),
	/** In the spec's order: by path, then by method in `GET PUT POST DELETE OPTIONS HEAD PATCH TRACE` order. */
	operations: z.array(operationSchema),
	/** Named shapes, so a shape used twice is stored once and a recursive shape ends. */
	shapes: z.record(z.string(), shapeNodeSchema),
	/**
	 * The types the spec declares (`components.schemas` of its first file), in the file's order
	 * (TS25): each one's shape is in `shapes` under `name`, even when no operation uses it, with
	 * the schema's own description. A shape named for an inline schema
	 * (`ListPhotosResponse`) or found only in another file is not a type.
	 */
	types: z.array(z.object({ name: z.string(), description: descriptionNodesSchema.nullable() })),
});
export type ApiModel = z.infer<typeof apiModelSchema>;

/** An operation part a difference can sit in. `response:<status>` names one response. */
const operationPartSchema = z.union([
	z.literal("operation"),
	z.literal("parameters"),
	z.literal("request"),
	z.templateLiteral(["response:", z.string()]),
]);
export type OperationPart = z.infer<typeof operationPartSchema>;

const differenceSchema = z.object({
	/** Stable within one answer: made from `at` and `trail`. */
	id: z.string(),
	/** Where it is: an operation's part (by the operation's key), or a named shape (by its name). */
	at: z.union([
		z.object({ operation: z.string(), part: operationPartSchema }),
		z.object({ shape: z.string() }),
	]),
	/**
	 * The field trail inside the shape; empty for the operation, the part or the shape itself.
	 * An array's items are the segment `[]`, an alternative the segment `|<index>`.
	 */
	trail: z.array(z.string()),
	kind: z.enum(["added", "removed", "changed"]),
	/** What changed, in words: "string → string | null", "no longer required". */
	details: z.array(z.string()),
	/**
	 * The same, for a note beside a line of an Example or Code diff, where both types are in
	 * view: a changed type or nullability reads "data type changed".
	 */
	inlineDetails: z.array(z.string()),
	breaksExistingClients: z.boolean(),
	needsNewServer: z.boolean(),
	/** Every operation it reaches, by key: one for an operation's own part, many for a named shape. */
	reaches: z.array(z.string()),
});
export type Difference = z.infer<typeof differenceSchema>;

const operationVerdictSchema = z.object({
	operation: z.string(),
	status: z.enum(["added", "removed", "changed", "same"]),
	breaksExistingClients: z.boolean(),
	needsNewServer: z.boolean(),
});
export type OperationVerdict = z.infer<typeof operationVerdictSchema>;

const specUnavailableReasonSchema = z.enum([
	"missing",
	"outside-root",
	"too-large",
	"unparseable",
	"unsupported-format",
]);
export type SpecUnavailableReason = z.infer<typeof specUnavailableReasonSchema>;

/** What `getApiExplorer` answers. */
export const apiExplorerResultSchema = z.discriminatedUnion("kind", [
	z.object({
		kind: z.literal("ok"),
		spec: apiModelSchema,
		/** Null when there is no before spec, or it could not be read (S15, S16), or the default one equals the spec (S6). */
		before: apiModelSchema.nullable(),
		/** What the author wrote in `before`, or the default (`openapi.yaml@HEAD`); null when `before` is null. */
		beforeLabel: z.string().nullable(),
		/** Null exactly when `before` is. */
		differences: z.array(differenceSchema).nullable(),
		/** One per operation of either spec; null exactly when `before` is. */
		operations: z.array(operationVerdictSchema).nullable(),
	}),
	/** The document has no `ApiExplorer` with that id. */
	z.object({ kind: z.literal("no-block") }),
	z.object({
		kind: z.literal("spec-unavailable"),
		reason: specUnavailableReasonSchema,
		message: z.string(),
	}),
]);
export type ApiExplorerResult = z.infer<typeof apiExplorerResultSchema>;
