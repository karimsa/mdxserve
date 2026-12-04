import { describe, expect, it } from "vitest";
import { COMPATIBILITY_TABLE } from "../../src/api-specs/compatibility.js";
import { diffModels } from "../../src/api-specs/diff.js";
import type { ApiModel, Difference, ShapeNode } from "../../src/api-specs/model.js";
import { exchange, field, model, object, operation, scalar } from "./models.js";

/** The one difference between two models, or a failure naming what was found instead. */
function only(before: ApiModel, after: ApiModel): Difference {
	const { differences } = diffModels(before, after);
	expect(differences).toHaveLength(1);
	return differences[0];
}

function notes(difference: Difference) {
	return {
		breaksExistingClients: difference.breaksExistingClients,
		needsNewServer: difference.needsNewServer,
	};
}

/**
 * One case per row: the row read from the before spec to the spec breaks
 * existing clients, and read with the two specs exchanged needs the new server.
 */
interface RowCase {
	row: string;
	before: ApiModel;
	after: ApiModel;
}

const request = (root: ShapeNode) => model([exchange(root, null)]);
const response = (root: ShapeNode) => model([exchange(null, root)]);

const ROWS: RowCase[] = [
	{
		row: "operation removed / added",
		before: model([operation("GET", "/a"), operation("GET", "/b")]),
		after: model([operation("GET", "/a")]),
	},
	{
		row: "request: field or parameter removed / added",
		before: request(object(field("a", scalar("string")), field("b", scalar("string")))),
		after: request(object(field("a", scalar("string")))),
	},
	{
		row: "request: required field or parameter added / removed",
		before: request(object(field("a", scalar("string")))),
		after: request(
			object(field("a", scalar("string")), field("b", scalar("string"), { required: true })),
		),
	},
	{
		row: "request: field becomes required / optional",
		before: request(object(field("a", scalar("string")))),
		after: request(object(field("a", scalar("string"), { required: true }))),
	},
	{
		row: "request: a limit tightens / loosens",
		before: request(object(field("a", scalar("string", { limits: { maxLength: 500 } })))),
		after: request(object(field("a", scalar("string", { limits: { maxLength: 280 } })))),
	},
	{
		row: "request: an allowed value removed / added",
		before: request(object(field("a", scalar("string", { values: ["x", "y"] })))),
		after: request(object(field("a", scalar("string", { values: ["x"] })))),
	},
	{
		row: "response: field removed / added",
		before: response(object(field("a", scalar("string")), field("b", scalar("string")))),
		after: response(object(field("a", scalar("string")))),
	},
	{
		row: "response: field becomes nullable / stops being nullable",
		before: response(object(field("a", scalar("string")))),
		after: response(object(field("a", scalar("string"), { nullable: true }))),
	},
	{
		row: "response: field becomes optional / required",
		before: response(object(field("a", scalar("string"), { required: true }))),
		after: response(object(field("a", scalar("string")))),
	},
	{
		row: "response: an allowed value added / removed",
		before: response(object(field("a", scalar("string", { values: ["x"] })))),
		after: response(object(field("a", scalar("string", { values: ["x", "y"] })))),
	},
	{
		row: "anywhere: a type changes",
		before: response(object(field("a", scalar("string")))),
		after: response(object(field("a", scalar("integer")))),
	},
];

describe("the compatibility table", () => {
	it("has the design's eleven rows", () => {
		expect(COMPATIBILITY_TABLE).toHaveLength(11);
		expect(ROWS).toHaveLength(COMPATIBILITY_TABLE.length);
	});

	describe.each(ROWS)("$row", ({ before, after }) => {
		it("breaks existing clients read from the before spec to the spec (S31)", () => {
			expect(only(before, after).breaksExistingClients).toBe(true);
		});

		it("needs the new server read with the specs exchanged (S32)", () => {
			expect(only(after, before).needsNewServer).toBe(true);
		});
	});

	it("gives each one-directional row its note in one direction only", () => {
		const oneWay = ROWS.filter(
			(rowCase) =>
				!rowCase.row.startsWith("anywhere") && !rowCase.row.includes("required field or parameter"),
		);
		for (const { before, after } of oneWay) {
			expect(notes(only(before, after))).toEqual({
				breaksExistingClients: true,
				needsNewServer: false,
			});
			expect(notes(only(after, before))).toEqual({
				breaksExistingClients: false,
				needsNewServer: true,
			});
		}
	});

	it("marks a type change in a request both ways too", () => {
		const before = request(object(field("a", scalar("string"))));
		const after = request(object(field("a", scalar("boolean"))));
		expect(notes(only(before, after))).toEqual({
			breaksExistingClients: true,
			needsNewServer: true,
		});
	});

	it("marks a required request field added both ways, since its removal breaks existing clients", () => {
		const [, , required] = ROWS;
		expect(notes(only(required.before, required.after))).toEqual({
			breaksExistingClients: true,
			needsNewServer: true,
		});
	});

	it("gives an optional request field added only the new-server note", () => {
		const before = request(object());
		const after = request(object(field("a", scalar("string"))));
		expect(notes(only(before, after))).toEqual({
			breaksExistingClients: false,
			needsNewServer: true,
		});
	});
});

describe("differences the table does not name", () => {
	const cases: { name: string; before: ApiModel; after: ApiModel }[] = [
		{
			name: "a response limit changing",
			before: response(object(field("a", scalar("integer", { limits: { maximum: 10 } })))),
			after: response(object(field("a", scalar("integer", { limits: { maximum: 5 } })))),
		},
		{
			name: "a format changing",
			before: request(object(field("a", scalar("string", { format: "date" })))),
			after: request(object(field("a", scalar("string", { format: "date-time" })))),
		},
		{
			name: "a default changing",
			before: request(object(field("a", scalar("integer"), { defaultValue: 10 }))),
			after: request(object(field("a", scalar("integer"), { defaultValue: 20 }))),
		},
		{
			name: "a parameter moving from one place to another",
			before: request(object(field("a", scalar("string"), { place: "query" }))),
			after: request(object(field("a", scalar("string"), { place: "header" }))),
		},
		{
			name: "a request field becoming nullable",
			before: request(object(field("a", scalar("string")))),
			after: request(object(field("a", scalar("string"), { nullable: true }))),
		},
		{
			name: "a changed summary, description and deprecated (S29)",
			before: model([operation("GET", "/a")]),
			after: model([
				operation("GET", "/a", {
					summary: "Read a",
					deprecated: true,
					description: [{ type: "paragraph", children: [{ type: "text", value: "Reads." }] }],
				}),
			]),
		},
		{
			name: "a field's description and deprecated",
			before: response(object(field("a", scalar("string")))),
			after: response(
				object(
					field("a", scalar("string"), {
						deprecated: true,
						description: [{ type: "paragraph", children: [{ type: "text", value: "A." }] }],
					}),
				),
			),
		},
	];

	it.each(cases)("$name has no compatibility note", ({ before, after }) => {
		for (const difference of [only(before, after), only(after, before)])
			expect(notes(difference)).toEqual({ breaksExistingClients: false, needsNewServer: false });
	});

	it("a response status added or removed has none", () => {
		const before = model([operation("GET", "/a", { responses: [] })]);
		const after = model([
			operation("GET", "/a", { responses: [{ status: "404", description: null, body: null }] }),
		]);
		expect(notes(only(before, after))).toEqual({
			breaksExistingClients: false,
			needsNewServer: false,
		});
		expect(only(after, before).kind).toBe("removed");
	});

	it("a media type changing has none", () => {
		const body = (mediaType: string) => ({
			mediaType,
			shape: { name: "Thing", root: scalar("string") },
		});
		const before = model([operation("POST", "/a", { request: body("application/json") })]);
		const after = model([operation("POST", "/a", { request: body("application/xml") })]);
		const difference = only(before, after);
		expect(difference.details).toEqual(["media type application/json → application/xml"]);
		expect(notes(difference)).toEqual({ breaksExistingClients: false, needsNewServer: false });
	});

	it("a changed type or nullability names the two types, and beside a diff line only says it changed", () => {
		const typed = (node: ShapeNode, nullable = false, required = true) =>
			response(object(field("a", node, { nullable, required })));
		const retyped = only(typed(scalar("string")), typed(scalar("integer")));
		expect(retyped.details).toEqual(["string → integer"]);
		expect(retyped.inlineDetails).toEqual(["data type changed"]);
		const nullable = only(typed(scalar("string")), typed(scalar("string"), true, false));
		expect(nullable.details).toEqual(["string → string | null", "no longer required"]);
		expect(nullable.inlineDetails).toEqual(["data type changed", "no longer required"]);
	});

	it("parameters of one name in two places are each compared with themselves", () => {
		const header = field("version", scalar("string"), { place: "header" });
		const query = field("version", scalar("integer"), { place: "query", required: true });
		const before = model([
			operation("GET", "/a", { parameters: { name: "P", root: object(header, query) } }),
		]);
		expect(diffModels(before, before).differences).toEqual([]);

		const after = model([
			operation("GET", "/a", {
				parameters: { name: "P", root: object(header, { ...query, required: false }) },
			}),
		]);
		const difference = only(before, after);
		expect(difference).toMatchObject({ trail: ["version"], details: ["no longer required"] });
		expect(notes(difference)).toEqual({ breaksExistingClients: false, needsNewServer: true });
	});

	it("a changed example value is no difference at all (S30)", () => {
		const before = response(object(field("a", scalar("string"), { example: "x" })));
		const after = response(object(field("a", scalar("string"), { example: "y" })));
		expect(diffModels(before, after).differences).toEqual([]);
	});
});
