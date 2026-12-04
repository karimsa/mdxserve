import { describe, expect, it } from "vitest";
import { shapeLines, type ShapeLinesInput } from "../../api-explorer/shape-lines";
import type { Difference } from "../../api-explorer/model";
import { field, object, photoBefore, photoDifferences, photoSpec, scalar } from "./photo-api";

const listPhotos = photoSpec.operations.find((operation) => operation.key === "GET /photos")!;
const listPhotosBefore = photoBefore.operations.find(
	(operation) => operation.key === "GET /photos",
)!;

function lines(part: "parameters" | "response:200", overrides: Partial<ShapeLinesInput> = {}) {
	const pick = (operation: typeof listPhotos) =>
		part === "parameters" ? operation.parameters! : operation.responses[0]!.body!.shape;
	return shapeLines({
		before: { shape: pick(listPhotosBefore), shapes: photoBefore.shapes },
		after: { shape: pick(listPhotos), shapes: photoSpec.shapes },
		at: { operation: listPhotos.key, part },
		differences: photoDifferences,
		view: "code",
		language: "typescript",
		side: "diff",
		...overrides,
	});
}

const find = (all: ReturnType<typeof lines>, text: string) =>
	all.filter((line) => line.text.includes(text));

describe("the Diff lines of Code", () => {
	it("mark an added field `added`, with its compatibility notes", () => {
		const [cursor] = find(lines("parameters"), "cursor");
		expect(cursor).toMatchObject({
			mark: "added",
			needsNewServer: true,
			breaksExistingClients: false,
		});
	});

	it("mark a removed field `removed`", () => {
		const [page] = find(lines("parameters"), "page");
		expect(page).toMatchObject({ mark: "removed", breaksExistingClients: true });
	});

	it("draw a field that reads the same and changed once, `changed`, with what changed (S46)", () => {
		const limit = find(lines("parameters"), "limit");
		expect(limit).toHaveLength(1);
		expect(limit[0]).toMatchObject({
			mark: "changed",
			details: ["≤ 100 → ≤ 200"],
			needsNewServer: true,
		});
	});

	it("draw a field whose line changed as its old line and its new one, the note on the new", () => {
		const takenAt = find(lines("response:200"), "takenAt");
		expect(takenAt.map((line) => line.mark)).toEqual(["removed", "added"]);
		expect(takenAt[0]!.details).toEqual([]);
		expect(takenAt[1]!.details).toContain("data type changed");
	});

	it("find a named shape's differences in its own declaration", () => {
		const all = lines("response:200");
		expect(find(all, "url: string;").find((line) => line.mark === "removed")).toMatchObject({
			breaksExistingClients: true,
		});
		// Variant's own url is new with Variant, not the url Photo lost.
		expect(
			all.filter((line) => line.text.includes("interface Variant")).map((line) => line.mark),
		).toEqual(["added"]);
	});

	it("leave unchanged fields unmarked", () => {
		const [albumId] = find(lines("parameters"), "albumId");
		expect(albumId).toMatchObject({ mark: "same", details: [] });
	});

	it("show one side unmarked in Previous and in Current", () => {
		expect(lines("parameters", { side: "previous" }).map((line) => line.text)).toContain(
			"  page?: number;",
		);
		expect(lines("parameters", { side: "current" }).every((line) => line.mark === "same")).toBe(
			true,
		);
	});
});

describe("the Diff lines of Example", () => {
	it("mark each field's line by its difference, not by its text", () => {
		const all = lines("response:200", { view: "example" });
		expect(find(all, '"takenAt"')).toEqual([
			expect.objectContaining({ mark: "changed", breaksExistingClients: true }),
		]);
		expect(find(all, '"total"')[0]).toMatchObject({ mark: "removed" });
		expect(find(all, '"nextCursor"')[0]).toMatchObject({ mark: "added" });
		expect(find(all, '"width"').every((line) => line.mark !== "changed")).toBe(true);
	});

	it("keep the commas of Current's JSON on every line Current has", () => {
		const all = lines("response:200", { view: "example" });
		const current = all.filter((line) => line.mark !== "removed").map((line) => line.text);
		expect(() => JSON.parse(current.join("\n"))).not.toThrow();
	});
});

describe("a part only one spec has, in an operation both have", () => {
	const at = { operation: "GET /albums", part: "parameters" as const };
	const shape = {
		name: "ListAlbumsParams",
		root: object([field("limit", scalar("integer"), { place: "query" })]),
	};
	const limit = (kind: "added" | "removed"): Difference => ({
		id: `limit ${kind}`,
		at,
		trail: ["limit"],
		kind,
		details: ["integer, optional"],
		inlineDetails: ["integer, optional"],
		breaksExistingClients: kind === "removed",
		needsNewServer: kind === "added",
		reaches: [at.operation],
	});
	const common = { at, language: "typescript" as const, side: "diff" as const, comparing: true };

	it.each(["code", "example"] as const)(
		"marks every line `added` in %s, each parameter with its own note",
		(view) => {
			const all = shapeLines({
				...common,
				before: null,
				after: { shape, shapes: {} },
				differences: [limit("added")],
				view,
			});
			expect(all.every((line) => line.mark === "added")).toBe(true);
			expect(find(all, "limit")).toEqual([
				expect.objectContaining({ needsNewServer: true, breaksExistingClients: false }),
			]);
		},
	);

	it("marks every line of a part the spec removed `removed`, whatever side is chosen", () => {
		const all = shapeLines({
			...common,
			before: { shape, shapes: {} },
			after: null,
			differences: [limit("removed")],
			view: "code",
			side: "current",
		});
		expect(all.map((line) => line.mark)).toEqual(["removed", "removed", "removed"]);
		expect(find(all, "limit")[0]).toMatchObject({ breaksExistingClients: true });
	});

	it("puts the part's own note on its first line", () => {
		const added: Difference = { ...limit("added"), at: { ...at, part: "request" }, trail: [] };
		const all = shapeLines({
			...common,
			at: added.at,
			before: null,
			after: { shape, shapes: {} },
			differences: [added],
			view: "example",
		});
		expect(all.map((line) => line.needsNewServer)).toEqual([true, false, false]);
	});

	it("stays unmarked with no before spec", () => {
		const all = shapeLines({
			...common,
			comparing: false,
			before: null,
			after: { shape, shapes: {} },
			differences: [],
			view: "code",
		});
		expect(all.every((line) => line.mark === "same")).toBe(true);
	});
});

describe("the Diff lines of Code when only a declaration's name differs", () => {
	// The server names an inline shape after the operation's `operationId`, which is no part of
	// the operation's identity (S27): renaming it changes no field.
	const root = (name: string) => ({
		name,
		root: object([
			field("limit", scalar("integer")),
			field("resize", object([field("maxEdge", scalar("integer"), { required: true })])),
		]),
	});
	const all = shapeLines({
		before: { shape: root("ListPhotosParams"), shapes: {} },
		after: { shape: root("SearchPhotosParams"), shapes: {} },
		at: { operation: "GET /photos", part: "parameters" },
		differences: [],
		view: "code",
		language: "typescript",
		side: "diff",
	});

	it("mark no line, and read as Current does", () => {
		expect(all.filter((line) => line.mark !== "same")).toEqual([]);
		expect(all.map((line) => line.text)).toEqual([
			"interface SearchPhotosParams {",
			"  limit?: number;",
			"  resize?: SearchPhotosParamsResize;",
			"}",
			"",
			"interface SearchPhotosParamsResize {",
			"  maxEdge: number;",
			"}",
		]);
	});
});
