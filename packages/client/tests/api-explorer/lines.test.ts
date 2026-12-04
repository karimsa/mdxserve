import { describe, expect, it } from "vitest";
import { shapeLines, type ShapeLinesInput } from "../../api-explorer/shape-lines";
import { photoBefore, photoDifferences, photoSpec } from "./photo-api";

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
		expect(takenAt[1]!.details).toContain("string → string | null");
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
