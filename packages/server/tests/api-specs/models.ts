import type { ApiModel, Field, Limits, Operation, ShapeNode } from "../../src/api-specs/model.js";

/** Builders for small neutral models, shared by the diff and compatibility tests. */

const NO_LIMITS: Limits = {
	minimum: null,
	maximum: null,
	exclusiveMinimum: false,
	exclusiveMaximum: false,
	minLength: null,
	maxLength: null,
	pattern: null,
};

export function scalar(
	type: "string" | "integer" | "number" | "boolean",
	options: { values?: (string | number)[]; limits?: Partial<Limits>; format?: string } = {},
): ShapeNode {
	return {
		kind: "scalar",
		type,
		format: options.format ?? null,
		values: options.values ?? null,
		limits: { ...NO_LIMITS, ...options.limits },
	};
}

export function field(name: string, node: ShapeNode, options: Partial<Field> = {}): Field {
	return {
		name,
		required: false,
		nullable: false,
		deprecated: false,
		place: null,
		description: null,
		node,
		...options,
	};
}

export function object(...fields: Field[]): ShapeNode {
	return { kind: "object", fields };
}

type Response = Operation["responses"][number];

/** An operation's parts, where a response's `label` may be left out (null, as in `http`). */
type OperationParts = Partial<Omit<Operation, "responses">> & {
	responses?: (Omit<Response, "label"> & Partial<Pick<Response, "label">>)[];
};

export function operation(method: string, path: string, parts: OperationParts = {}): Operation {
	const { responses = [], ...rest } = parts;
	return {
		key: `${method} ${path}`,
		method,
		path,
		name: null,
		service: null,
		isStatic: false,
		summary: null,
		description: null,
		tags: [],
		deprecated: false,
		parameters: null,
		request: null,
		...rest,
		responses: responses.map((response) => ({ label: null, ...response })),
	};
}

/** `POST /things` whose request body is `request` and whose 200 response body is `response`. */
export function exchange(request: ShapeNode | null, response: ShapeNode | null): Operation {
	return operation("POST", "/things", {
		request: request && {
			mediaType: "application/json",
			shape: { name: "ThingRequest", root: request },
		},
		responses: [
			{
				status: "200",
				description: null,
				body: response && {
					mediaType: "application/json",
					shape: { name: "ThingResponse", root: response },
				},
			},
		],
	});
}

export function model(operations: Operation[], shapes: Record<string, ShapeNode> = {}): ApiModel {
	return {
		format: "openapi",
		interfaceType: "http",
		title: "Test API",
		version: "1",
		description: null,
		tags: [],
		operations,
		shapes,
		types: [],
	};
}
