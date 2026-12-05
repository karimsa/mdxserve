import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { detectFormat, parseSpecText } from "../../src/api-specs/formats/detect.js";
import {
	externalRefFiles,
	parseOpenApi,
	type Describe,
	type SpecFiles,
} from "../../src/api-specs/formats/openapi.js";
import { DescriptionParser } from "../../src/api-specs/descriptions.js";
import {
	apiExplorerResultSchema,
	type ApiModel,
	type ShapeNode,
} from "../../src/api-specs/model.js";
import { DocumentService } from "../../src/document/service.js";
import { assetUrl } from "../../src/assets/url.js";
import { builtinRegistry } from "../helpers/components.js";

const FIXTURES = path.join(import.meta.dirname, "../fixtures/api-specs");

/** Descriptions as plain text, so a test reads what a description said. */
const plainDescribe: Describe = (markdown) => [
	{ type: "paragraph", children: [{ type: "text", value: markdown }] },
];

function read(
	files: Record<string, string>,
	main: string,
	describer = plainDescribe,
	interfaceType: ApiModel["interfaceType"] = "http",
): ApiModel {
	const parsed = new Map<string, unknown>();
	for (const [name, text] of Object.entries(files)) {
		const result = parseSpecText(text);
		if (result.kind !== "ok") throw new Error(result.message);
		parsed.set(name, result.value);
	}
	const spec: SpecFiles = {
		main,
		files: parsed,
		resolve: (from, written) => path.posix.join(path.posix.dirname(from), written),
	};
	const { model } = parseOpenApi(spec, describer, interfaceType);
	apiExplorerResultSchema.parse({
		kind: "ok",
		spec: model,
		before: null,
		beforeLabel: null,
		differences: null,
		operations: null,
	});
	return model;
}

function fixture(name: string): string {
	return fs.readFileSync(path.join(FIXTURES, name), "utf8");
}

function fieldsOf(node: ShapeNode | undefined) {
	if (node?.kind !== "object") throw new Error(`not an object: ${JSON.stringify(node)}`);
	return Object.fromEntries(node.fields.map((field) => [field.name, field]));
}

describe("parseSpecText and detectFormat", () => {
	it("reads JSON and YAML", () => {
		expect(parseSpecText('{"openapi":"3.1.0"}')).toEqual({
			kind: "ok",
			value: { openapi: "3.1.0" },
		});
		expect(parseSpecText("openapi: 3.0.3\n")).toEqual({ kind: "ok", value: { openapi: "3.0.3" } });
	});

	it("calls text that is neither unparseable", () => {
		expect(parseSpecText("a: [\n").kind).toBe("unparseable");
	});

	it("refuses YAML whose alias holds itself, which no walk of it would finish", () => {
		expect(parseSpecText("openapi: 3.0.3\nloop: &loop\n  again: *loop\n")).toEqual({
			kind: "unparseable",
			message: "a YAML alias in it holds itself",
		});
		// A value two aliases share is not a cycle.
		expect(parseSpecText("one: &one { a: 1 }\ntwo: [*one, *one]\n").kind).toBe("ok");
	});

	it("reads OpenAPI 3.0 and 3.1", () => {
		expect(detectFormat({ openapi: "3.0.3" })).toEqual({
			kind: "ok",
			format: "openapi",
			version: "3.0.3",
		});
		expect(detectFormat({ openapi: "3.1.0" })).toMatchObject({ kind: "ok" });
	});

	it("refuses Swagger 2.0 and other versions as unsupported", () => {
		expect(detectFormat({ swagger: "2.0" })).toMatchObject({ kind: "unsupported" });
		expect(detectFormat({ openapi: "4.0.0" })).toMatchObject({ kind: "unsupported" });
	});

	it("calls a value that names no format not a spec", () => {
		expect(detectFormat({ title: "x" })).toMatchObject({ kind: "unparseable" });
		expect(detectFormat(["openapi"])).toMatchObject({ kind: "unparseable" });
		expect(detectFormat("openapi: 3")).toMatchObject({ kind: "unparseable" });
	});
});

describe("parseOpenApi on the fixture", () => {
	const files = {
		"photos-v1.yaml": fixture("photos-v1.yaml"),
		"common.yaml": fixture("common.yaml"),
	};
	const model = read(files, "photos-v1.yaml");

	it("reads the info, the tags and every operation in order", () => {
		expect(model.title).toBe("Photo Library API");
		expect(model.version).toBe("1.4.0");
		expect(model.tags.map((tag) => tag.name)).toEqual(["Photos", "Albums"]);
		expect(model.operations.map((operation) => operation.key)).toEqual([
			"GET /photos",
			"POST /photos",
			"GET /photos/{photoId}",
			"GET /photos/{photoId}/thumbnail",
			"GET /albums",
			"GET /albums/{albumId}",
		]);
	});

	it("names the files a spec's $refs point at", () => {
		const parsed = parseSpecText(files["photos-v1.yaml"]);
		expect(parsed.kind).toBe("ok");
		expect(externalRefFiles(parsed.kind === "ok" ? parsed.value : null)).toEqual(["./common.yaml"]);
	});

	it("reads parameters as one object shape whose fields carry their place", () => {
		const list = model.operations[0];
		expect(list.parameters?.name).toBe("ListPhotosParams");
		const fields = fieldsOf(list.parameters?.root);
		expect(Object.keys(fields)).toEqual(["albumId", "limit", "page", "sort"]);
		expect(fields.limit).toMatchObject({
			place: "query",
			required: false,
			defaultValue: 20,
			node: { kind: "scalar", type: "integer", limits: { minimum: 1, maximum: 100 } },
		});
		expect(fields.sort.node).toMatchObject({ values: ["newest", "oldest", "popular"] });
	});

	it("reads a path-level parameter $ref into each of the path's operations", () => {
		const getPhoto = model.operations[2];
		expect(fieldsOf(getPhoto.parameters?.root).photoId).toMatchObject({
			place: "path",
			required: true,
		});
	});

	it("names a body after its schema when that is a $ref, and stores the shape once", () => {
		const upload = model.operations[1];
		expect(upload.request).toMatchObject({
			mediaType: "application/json",
			shape: { name: "UploadPhotoRequest", root: { kind: "named", name: "UploadPhotoRequest" } },
		});
		expect(upload.responses.map((response) => response.status)).toEqual(["201", "400"]);
		expect(upload.responses[0].body?.shape.root).toEqual({ kind: "named", name: "Photo" });
	});

	it("follows a $ref to another file (S17)", () => {
		const upload = model.operations[1];
		expect(upload.responses[1].body?.shape.root).toEqual({ kind: "named", name: "Error" });
		expect(Object.keys(fieldsOf(model.shapes.Error))).toEqual(["code", "message"]);
		expect(fieldsOf(model.shapes.Error).code.example).toBe("photo_not_found");
	});

	it("follows a response $ref", () => {
		expect(model.operations[0].responses[1]).toMatchObject({
			status: "401",
			body: { shape: { root: { kind: "named", name: "Error" } } },
		});
	});

	it("merges allOf into one object (S18)", () => {
		const photo = fieldsOf(model.shapes.Photo);
		expect(Object.keys(photo)).toEqual([
			"id",
			"width",
			"height",
			"url",
			"legacyUrl",
			"takenAt",
			"status",
			"source",
		]);
		expect(photo.width.required).toBe(true);
		expect(photo.url.required).toBe(true);
		expect(photo.takenAt.required).toBe(false);
		// PhotoBase is merged into Photo, never named by it; it is still a declared type (TS25).
		expect(JSON.stringify(model.shapes.Photo)).not.toContain('"PhotoBase"');
		expect(model.types.map((type) => type.name)).toContain("PhotoBase");
	});

	it("keeps oneOf as alternatives (S18)", () => {
		const source = model.shapes.UploadSource;
		expect(source.kind).toBe("alternatives");
		if (source.kind !== "alternatives") return;
		expect(source.of.map((member) => Object.keys(fieldsOf(member)))).toEqual([
			["url"],
			["uploadId"],
		]);
	});

	it("ends a recursive shape at its name", () => {
		expect(fieldsOf(model.shapes.Album).parent.node).toEqual({ kind: "named", name: "Album" });
	});

	it("names a media type that is not JSON, and leaves a body's example out", () => {
		expect(model.operations[3].responses[0].body).toMatchObject({
			mediaType: "image/jpeg",
			shape: {
				name: "GetThumbnailResponse",
				root: { kind: "scalar", type: "string", format: "binary" },
			},
		});
	});
});

describe("parseOpenApi", () => {
	const minimal = (paths: string, extra = "") =>
		`openapi: 3.1.0\ninfo:\n  title: T\n  version: "1"\npaths:\n${paths}${extra}`;

	it("reads 3.1's null type and 3.0's nullable alike", () => {
		const model = read(
			{
				"a.yaml": minimal(`  /a:
    get:
      responses:
        "200":
          description: ok
          content:
            application/json:
              schema:
                type: object
                properties:
                  one: { type: [string, "null"] }
                  two: { type: string, nullable: true }
                  three: { oneOf: [{ type: string }, { type: "null" }] }
                  four: { type: string }
`),
			},
			"a.yaml",
		);
		const fields = fieldsOf(model.operations[0].responses[0].body?.shape.root);
		expect(
			[fields.one, fields.two, fields.three, fields.four].map((field) => field.nullable),
		).toEqual([true, true, true, false]);
		expect(fields.three.node).toMatchObject({ kind: "scalar", type: "string" });
	});

	it("reads 3.1's numeric exclusive bounds", () => {
		const model = read(
			{
				"a.yaml": minimal(`  /a:
    get:
      parameters:
        - { name: n, in: query, schema: { type: number, exclusiveMinimum: 0, maximum: 10 } }
      responses: {}
`),
			},
			"a.yaml",
		);
		expect(fieldsOf(model.operations[0].parameters?.root).n.node).toMatchObject({
			limits: { minimum: 0, exclusiveMinimum: true, maximum: 10, exclusiveMaximum: false },
		});
	});

	it("takes the JSON media type of several, else the first (S19)", () => {
		const model = read(
			{
				"a.yaml": minimal(`  /a:
    post:
      requestBody:
        content:
          text/plain: { schema: { type: string } }
          application/problem+json: { schema: { type: integer } }
          application/json: { schema: { type: boolean } }
      responses:
        "200":
          description: ok
          content:
            text/csv: { schema: { type: string } }
            application/xml: { schema: { type: integer } }
`),
			},
			"a.yaml",
		);
		expect(model.operations[0].request?.mediaType).toBe("application/json");
		expect(model.operations[0].responses[0].body?.mediaType).toBe("text/csv");
	});

	it("ignores webhooks, callbacks, links, security and servers (S20)", () => {
		const model = read(
			{
				"a.yaml": minimal(
					`  /a:
    get:
      security: [{ key: [] }]
      callbacks: { onDone: { "{$request.body#/url}": { post: { responses: {} } } } }
      responses:
        "200":
          description: ok
          links: { self: { operationId: x } }
`,
					`servers: [{ url: "https://api.example.com" }]\nwebhooks:\n  ping:\n    post:\n      responses: {}\n`,
				),
			},
			"a.yaml",
		);
		expect(model.operations.map((operation) => operation.key)).toEqual(["GET /a"]);
	});

	it("leaves a $ref it cannot resolve as any", () => {
		const model = read(
			{
				"a.yaml": minimal(`  /a:
    get:
      responses:
        "200":
          description: ok
          content:
            application/json: { schema: { $ref: "./missing.yaml#/Thing" } }
`),
			},
			"a.yaml",
		);
		expect(model.operations[0].responses[0].body?.shape.root).toEqual({ kind: "any" });
	});

	/** A spec whose one response is `schema`, with `schemas` as its components. */
	const withSchemas = (schema: unknown, schemas: Record<string, unknown>) =>
		JSON.stringify({
			openapi: "3.0.3",
			info: { title: "T", version: "1" },
			paths: {
				"/a": {
					get: {
						responses: {
							"200": { description: "ok", content: { "application/json": { schema } } },
						},
					},
				},
			},
			components: { schemas },
		});
	const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });

	it("reads a shape at the end of a long chain of named shapes", () => {
		const schemas: Record<string, unknown> = {};
		for (let index = 0; index < 200; index++)
			schemas[`Link${index}`] = { type: "object", properties: { next: ref(`Link${index + 1}`) } };
		schemas.Link200 = { type: "object", properties: { id: { type: "string" } } };
		const model = read({ "a.json": withSchemas(ref("Link0"), schemas) }, "a.json");
		expect(Object.keys(model.shapes)).toHaveLength(201);
		expect(fieldsOf(model.shapes.Link200).id.node).toMatchObject({ kind: "scalar" });
	});

	it("reads an allOf of one $ref beside annotations as that named shape", () => {
		const model = read(
			{
				"a.json": withSchemas(ref("Tree"), {
					Tree: {
						type: "object",
						properties: {
							left: { allOf: [ref("Tree")], nullable: true },
							right: { allOf: [ref("Tree"), { description: "The other side." }] },
							size: { allOf: [{ type: "integer" }] },
						},
					},
				}),
			},
			"a.json",
		);
		const tree = fieldsOf(model.shapes.Tree);
		expect(tree.left).toMatchObject({ nullable: true, node: { kind: "named", name: "Tree" } });
		expect(tree.right.node).toEqual({ kind: "named", name: "Tree" });
		expect(tree.size.node).toMatchObject({ kind: "scalar", type: "integer" });
	});

	it("refuses a spec whose allOfs repeat one another without end", () => {
		const grown = (name: string) => ({
			allOf: [ref(name), { type: "object", properties: { more: { type: "string" } } }],
		});
		const text = withSchemas(ref("Tree"), {
			Tree: { type: "object", properties: { left: grown("Tree"), right: grown("Tree") } },
		});
		expect(() => read({ "a.json": text }, "a.json")).toThrow(/more than 100000 shapes/);
	});

	it("names shapes from different files apart when their names clash", () => {
		const model = read(
			{
				"a.yaml": minimal(
					`  /a:
    get:
      responses:
        "200":
          description: ok
          content:
            application/json:
              schema:
                type: object
                properties:
                  mine: { $ref: "#/components/schemas/Error" }
                  theirs: { $ref: "./b.yaml#/components/schemas/Error" }
`,
					`components:\n  schemas:\n    Error: { type: string }\n`,
				),
				"b.yaml": "components:\n  schemas:\n    Error: { type: integer }\n",
			},
			"a.yaml",
		);
		expect(Object.keys(model.shapes).sort()).toEqual(["Error", "Error2"]);
	});
});

describe("the declared types (TS25)", () => {
	const spec = `openapi: 3.1.0
info: { title: T, version: "1" }
paths:
  /photos:
    get:
      responses:
        "200":
          description: ok
          content:
            application/json:
              schema:
                type: object
                properties:
                  items: { type: array, items: { $ref: "#/components/schemas/Photo" } }
                  error: { $ref: "./common.yaml#/components/schemas/Error" }
components:
  schemas:
    Zebra:
      description: Declared first, used by nothing.
      type: string
      enum: [a, b]
    Photo:
      description: A stored photo.
      type: object
      properties:
        id: { type: string }
    Error: { type: integer }
    a/b: { type: boolean }
    "Foo%2FBar": { type: number }
`;
	const model = read(
		{ "a.yaml": spec, "common.yaml": "components:\n  schemas:\n    Error: { type: string }\n" },
		"a.yaml",
	);

	it("lists the schemas under components.schemas in the file's order, with their descriptions", () => {
		expect(model.types.map((type) => type.name)).toEqual([
			"Zebra",
			"Photo",
			"Error",
			"a/b",
			"Foo%2FBar",
		]);
		expect(model.types[0].description).toEqual([
			{
				type: "paragraph",
				children: [{ type: "text", value: "Declared first, used by nothing." }],
			},
		]);
		expect(model.types[2].description).toBeNull();
	});

	it("keeps the shape of a type no operation uses", () => {
		expect(model.shapes.Zebra).toMatchObject({
			kind: "scalar",
			type: "string",
			values: ["a", "b"],
		});
		expect(model.shapes["a/b"]).toMatchObject({ kind: "scalar", type: "boolean" });
		// A key that reads as a URI escape is still its own type, not the key it would decode to.
		expect(model.shapes["Foo%2FBar"]).toMatchObject({ kind: "scalar", type: "number" });
	});

	it("gives a declared type its own name ahead of another file's shape of that name", () => {
		expect(model.shapes.Error).toMatchObject({ kind: "scalar", type: "integer" });
		expect(model.shapes.Error2).toMatchObject({ kind: "scalar", type: "string" });
		expect(model.types.map((type) => type.name)).not.toContain("Error2");
	});

	it("leaves out a name made up for an inline shape", () => {
		const shape = model.operations[0].responses[0].body?.shape;
		expect(shape?.name).toBe("GetPhotosResponse");
		expect(model.types.map((type) => type.name)).not.toContain("GetPhotosResponse");
	});

	it("is empty for a spec that declares none", () => {
		const bare = read(
			{ "b.yaml": `openapi: 3.0.3\ninfo: { title: T, version: "1" }\npaths: {}\n` },
			"b.yaml",
		);
		expect(bare.types).toEqual([]);
	});
});

describe("descriptions (S22)", () => {
	const parser = new DocumentService(builtinRegistry, assetUrl);

	it("are parsed as Markdown with ids that cannot collide with the document's", () => {
		const descriptions = new DescriptionParser(parser, "s");
		const nodes = descriptions.parse("Intro **bold**.\n\n## Usage\n\nText.", "/root/openapi.yaml");
		expect(nodes?.[0]).toMatchObject({ type: "preamble", id: "~api-s1>~preamble" });
		expect(nodes?.[1]).toMatchObject({ type: "section", id: "~api-s1>usage" });
		const again = descriptions.parse("## Usage", "/root/openapi.yaml");
		expect(again?.[0]).toMatchObject({ id: "~api-s2>usage" });
	});

	it("drop builtins, so an explorer cannot nest", () => {
		const descriptions = new DescriptionParser(parser, "b");
		const nodes = descriptions.parse(
			'Before.\n\n<ApiExplorer id="x" interfaceType="http" spec="./a.yaml" />\n\n<Callout>Note</Callout>\n\nAfter <Badge>new</Badge>.',
			"/root/openapi.yaml",
		);
		expect(JSON.stringify(nodes)).not.toContain('"component"');
		expect(JSON.stringify(nodes)).toContain("Before.");
	});
});
