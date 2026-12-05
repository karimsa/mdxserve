import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseSpecText } from "../../src/api-specs/formats/detect.js";
import { parseOpenApi, type Describe } from "../../src/api-specs/formats/openapi.js";
import { checkConvention } from "../../src/api-specs/convention.js";
import { diffModels } from "../../src/api-specs/diff.js";
import {
	apiExplorerResultSchema,
	type ApiModel,
	type InterfaceType,
	type Operation,
} from "../../src/api-specs/model.js";

/** The reader in `code` (TS5–TS15, TS36), over the example spec and two agent-written ones. */

type ParsedSpec = ReturnType<typeof parseOpenApi>;

const FIXTURES = path.join(import.meta.dirname, "../fixtures");

const describeAsText: Describe = (markdown) => [
	{ type: "paragraph", children: [{ type: "text", value: markdown }] },
];

/** What `describeAsText` was given: the description's source, after the reader took annotations out. */
function plainText(nodes: ApiModel["description"]): string | null {
	const [paragraph] = nodes ?? [];
	if (paragraph?.type !== "paragraph") return null;
	const [first] = paragraph.children;
	return first?.type === "text" ? first.value : null;
}

function parse(text: string, interfaceType: InterfaceType = "code"): ParsedSpec {
	const parsed = parseSpecText(text);
	if (parsed.kind !== "ok") throw new Error(parsed.message);
	const result = parseOpenApi(
		{ main: "spec.yaml", files: new Map([["spec.yaml", parsed.value]]), resolve: (_, to) => to },
		describeAsText,
		interfaceType,
	);
	apiExplorerResultSchema.parse({
		kind: "ok",
		spec: result.model,
		before: null,
		beforeLabel: null,
		differences: null,
		operations: null,
	});
	return result;
}

function fixture(name: string, interfaceType: InterfaceType = "code"): ParsedSpec {
	return parse(fs.readFileSync(path.join(FIXTURES, name), "utf8"), interfaceType);
}

function method(model: ApiModel, name: string): Operation {
	const found = model.operations.find(
		(operation) => `${operation.service}.${operation.name}` === name || operation.name === name,
	);
	if (!found) throw new Error(`no method ${name}`);
	return found;
}

const fieldNames = (operation: Operation) =>
	operation.parameters?.root.kind === "object"
		? operation.parameters.root.fields.map((field) => field.name)
		: null;

describe("reading the example spec as a code interface", () => {
	const { model, convention } = fixture("api-specs/invites-v2.yaml");

	it("reads each operation as a method of its service (TS6)", () => {
		expect(
			model.operations.map((operation) => [operation.service, operation.name, operation.isStatic]),
		).toEqual([
			["Mailer", "send", false],
			["InviteService", "new", true],
			["InviteService", "invite", false],
			["InviteService", "revoke", false],
			["InviteService", "normalize_email", true],
		]);
	});

	it("reads a service's kind and takes the annotations it reads out of descriptions (TS10, TS11, TS13)", () => {
		expect(model.tags.map((tag) => [tag.name, tag.kind])).toEqual([
			["Mailer", "trait"],
			["InviteService", "class"],
		]);
		expect(plainText(model.tags[0]!.description)).toBe("Sends mail on behalf of a team.\n");
		// `@since` is no annotation the explorer reads: it stays.
		expect(plainText(model.tags[1]!.description)).toBe(
			"Invites people to teams and keeps track of the invitations.\n@since 2.0\n",
		);
		expect(method(model, "InviteService.normalize_email").description).toBeNull();
		expect(plainText(method(model, "InviteService.invite").description)).toBe(
			"Sends the invitation at once.\n@deprecated use invite_many for more than one address\n",
		);
	});

	it("reads the request body's fields as the input, in the file's order (TS7, TS34)", () => {
		const invite = method(model, "InviteService.invite");
		expect(invite.request).toBeNull();
		expect(invite.parameters?.name).toBe("InviteServiceInviteInput");
		expect(fieldNames(invite)).toEqual(["team_id", "email", "role"]);
		const root = invite.parameters?.root;
		if (root?.kind !== "object") throw new Error("not an object");
		expect(root.fields.map((field) => [field.required, field.place])).toEqual([
			[true, null],
			[true, null],
			[false, null],
		]);
	});

	it("reads the first 2xx as the result and each alternative of default as an error (TS8, TS9)", () => {
		const invite = method(model, "InviteService.invite");
		expect(invite.responses.map((response) => [response.status, response.label])).toEqual([
			["200", "Invite"],
			["default:InviteError", "InviteError"],
			["default:MailError", "MailError"],
		]);
		expect(
			method(model, "InviteService.revoke").responses.map((response) => [
				response.status,
				response.label,
				response.body === null,
			]),
		).toEqual([
			["204", null, true],
			["default:InviteError", "InviteError", false],
		]);
		expect(method(model, "Mailer.send").responses.map((response) => response.status)).toEqual([
			"204",
			"default:MailError",
		]);
	});

	it("names a method's own shapes <Service><Method>Input and <Service><Method>Result (TS36)", () => {
		const normalize = method(model, "InviteService.normalize_email");
		expect(normalize.parameters?.name).toBe("InviteServiceNormalizeEmailInput");
		expect(normalize.responses[0]?.body?.shape.name).toBe("InviteServiceNormalizeEmailResult");
		expect(normalize.responses[0]?.label).toBe("InviteServiceNormalizeEmailResult");
	});

	it("finds nothing against the convention", () => {
		expect(convention && checkConvention(convention)).toEqual({ operations: [], tags: [] });
	});
});

describe("reading agent-written code specs", () => {
	it("reads a Rust crate's spec, x- keys and all, without reading any x- key (TS5)", () => {
		const { model, convention } = fixture("code-interfaces/bookings.yaml");
		expect(model.tags.map((tag) => [tag.name, tag.kind])).toEqual([
			["RoomCatalog", null],
			["BookingNotifier", null],
			["BookingService", null],
		]);
		// `x-static: true` is not `@static`.
		expect(model.operations.every((operation) => !operation.isStatic)).toBe(true);
		expect(method(model, "BookingService.new").name).toBe("new");
		expect(fieldNames(method(model, "BookingService.new"))).toEqual(["catalog", "notifier"]);
		expect(
			method(model, "BookingService.book").responses.map((response) => response.status),
		).toEqual(["200", "default:BookingError"]);
		// A nullable result is the type alone.
		expect(method(model, "RoomCatalog.room").responses[0]?.label).toBe("Room");
		expect(method(model, "BookingService.hours_between").responses[0]?.label).toBe(
			"BookingServiceHoursBetweenResult",
		);
		expect(convention && checkConvention(convention)).toEqual({ operations: [], tags: [] });
	});

	it("reads a Python package's spec, its constructor an ordinary method", () => {
		const { model } = fixture("code-interfaces/sessions.yaml");
		const init = method(model, "SessionService.__init__");
		expect(init.parameters?.name).toBe("SessionServiceInitInput");
		expect(fieldNames(init)).toEqual(["verifier", "store", "ttl_minutes"]);
		expect(
			method(model, "SessionService.login").responses.map((response) => response.label),
		).toEqual(["Session", "InvalidCredentials", "RateLimited"]);
		expect(model.tags.find((tag) => tag.name === "SessionService")?.kind).toBeNull();
	});
});

describe("the skill's example (skills/mdxserve/CODE-INTERFACES.md)", () => {
	const skill = fs.readFileSync(
		path.join(import.meta.dirname, "../../skills/mdxserve/CODE-INTERFACES.md"),
		"utf8",
	);
	const yaml = /```yaml\n([\s\S]*?)\n```/.exec(skill)?.[1];
	if (yaml === undefined) throw new Error("CODE-INTERFACES.md has no yaml example");
	const { model, convention } = parse(yaml);

	it("follows the convention and uses no x- key", () => {
		expect(convention && checkConvention(convention)).toEqual({ operations: [], tags: [] });
		expect(yaml).not.toMatch(/\bx-/);
	});

	it("reads as the services, methods, static flag, kinds and errors the example shows", () => {
		expect(model.tags.map((tag) => [tag.name, tag.kind, tag.description])).toEqual([
			["Mailer", "trait", null],
			["InviteService", "struct", null],
		]);
		expect(
			model.operations.map((operation) => [
				operation.service,
				operation.name,
				operation.isStatic,
				operation.responses.map((response) => response.label ?? response.status),
			]),
		).toEqual([
			["Mailer", "send", false, ["204", "MailError"]],
			["InviteService", "invite", false, ["Invite", "InviteError"]],
			["InviteService", "list", false, ["PageOfInvite"]],
			["InviteService", "revoke", false, ["204", "InviteError"]],
			["InviteService", "normalize_email", true, ["InviteServiceNormalizeEmailResult"]],
		]);
		expect(fieldNames(method(model, "InviteService.invite"))).toEqual(["team_id", "email", "role"]);
		expect(model.types.map((type) => type.name)).toEqual([
			"Invite",
			"Role",
			"InviteError",
			"PageOfInvite",
			"MailError",
		]);
	});
});

const OFF_CONVENTION = `
openapi: 3.1.0
info: { title: Odd, version: "1" }
tags:
  - name: Store
    description: |
      @struct
      @class
      Keeps things.
paths:
  /things/{id}:
    parameters:
      - { name: id, in: path, required: true, schema: { type: string } }
    get:
      operationId: getThing
      tags: [Store]
      parameters:
        - { name: fresh, in: query, schema: { type: boolean } }
      requestBody:
        content:
          application/json:
            schema:
              type: object
              properties:
                hint: { type: string }
      responses:
        "200":
          description: The thing
          content:
            application/json:
              schema: { type: object, properties: { id: { type: string } } }
        "404":
          description: No thing
          content:
            application/json:
              schema: { type: object, properties: { message: { type: string } } }
        default:
          description: Errors
          content:
            application/json:
              schema:
                oneOf:
                  - { type: object, properties: { code: { type: integer } } }
                  - { type: object, properties: { reason: { type: string } } }
                  - { type: "null" }
  /things:
    post:
      tags: [Store]
      requestBody:
        content:
          application/json:
            schema: { type: array, items: { type: string } }
      responses:
        "201": { description: Made }
        "202": { description: Queued }
`;

describe("a spec that does not follow the convention (TS14, TS15)", () => {
	const { model, convention } = parse(OFF_CONVENTION);

	it("still draws each operation as a method, named by its operationId or its method and path", () => {
		expect(model.operations.map((operation) => [operation.name, operation.service])).toEqual([
			["getThing", null],
			["POST /things", null],
		]);
		expect(model.tags).toEqual([{ name: "Store", kind: "struct", description: expect.anything() }]);
	});

	it("puts the body's fields before the parameters, none with a place", () => {
		const get = method(model, "getThing");
		expect(get.parameters?.name).toBe("GetThingInput");
		expect(fieldNames(get)).toEqual(["hint", "id", "fresh"]);
		const root = get.parameters?.root;
		if (root?.kind !== "object") throw new Error("not an object");
		expect(root.fields.every((field) => field.place === null)).toBe(true);
		expect(method(model, "POST /things").parameters?.root.kind).toBe("array");
	});

	it("keys every error apart: default's alternatives, then the other statuses", () => {
		expect(
			method(model, "getThing").responses.map((response) => [response.status, response.label]),
		).toEqual([
			["200", "GetThingResult"],
			["default:GetThingError1", "GetThingError1"],
			["default:GetThingError2", "GetThingError2"],
			["404", "GetThingError404"],
		]);
		expect(method(model, "POST /things").responses.map((response) => response.status)).toEqual([
			"201",
			"202",
		]);
	});

	it("names every offender and why", () => {
		expect(convention && checkConvention(convention)).toEqual({
			operations: [
				{
					label: "getThing",
					reasons: [
						"its operationId is not <Service>.<method> with <Service> among its tags",
						"it is a GET, not a POST",
						"it declares parameters",
						"it has a response other than a 2xx and default (404)",
					],
				},
				{
					label: "POST /things",
					reasons: ["it has no operationId", "it has more than one 2xx response (201, 202)"],
				},
			],
			tags: [{ name: "Store", kinds: ["struct", "class"] }],
		});
	});
});

describe("an HTTP API is read as before", () => {
	it("searches no description for annotations and leaves the new fields empty (TS3)", () => {
		const text = OFF_CONVENTION.replace("@struct", "@struct\n      @static");
		const { model, convention } = parse(text, "http");
		expect(convention).toBeNull();
		expect(model.tags[0]?.kind).toBeNull();
		expect(plainText(model.tags[0]?.description ?? null)).toContain("@struct");
		for (const operation of model.operations) {
			expect(operation).toMatchObject({ name: null, service: null, isStatic: false });
			for (const response of operation.responses) expect(response.label).toBeNull();
		}
		const get = model.operations[0]!;
		expect(get.request?.shape.name).toBe("GetThingRequest");
		expect(get.responses.map((response) => response.status)).toEqual(["200", "404", "default"]);
	});

	it("reads one file both ways", () => {
		const http = fixture("api-specs/invites-v2.yaml", "http").model;
		const invite = http.operations.find((operation) => operation.path === "/InviteService/invite");
		expect(invite?.request?.shape.name).toBe("InviteServiceInviteRequest");
		expect(invite?.responses.map((response) => response.status)).toEqual(["200", "default"]);
	});
});

describe("comparing two code specs", () => {
	const before = fixture("api-specs/invites-v1.yaml").model;
	const after = fixture("api-specs/invites-v2.yaml").model;
	const { differences, operations } = diffModels(before, after);

	it("finds an added error type as an added response", () => {
		expect(differences).toContainEqual(
			expect.objectContaining({
				at: { operation: "POST /InviteService/invite", part: "response:default:MailError" },
				kind: "added",
			}),
		);
	});

	it("marks a parameter whose type changed, which breaks existing callers", () => {
		expect(differences).toContainEqual(
			expect.objectContaining({
				at: { operation: "POST /InviteService/invite", part: "parameters" },
				trail: ["team_id"],
				kind: "changed",
				details: ["string → integer"],
				breaksExistingClients: true,
				needsNewServer: true,
			}),
		);
	});

	it("finds an added method and a changed error type", () => {
		expect(
			operations.find((verdict) => verdict.operation === "POST /InviteService/revoke"),
		).toMatchObject({ status: "added" });
		expect(differences).toContainEqual(
			expect.objectContaining({ at: { shape: "InviteError" }, trail: ["code"], kind: "changed" }),
		);
	});
});
