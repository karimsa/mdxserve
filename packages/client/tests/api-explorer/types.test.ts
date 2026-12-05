import { describe, expect, it } from "vitest";
import { filterTypes, linkPieces, typeRows, typeSpellings, usedBy } from "../../api-explorer/types";
import type { ApiModel } from "../../api-explorer/model";
import {
	field,
	named,
	object,
	photoBefore,
	photoDifferences,
	photoSpec,
	scalar,
} from "./photo-api";

const rows = typeRows(photoSpec, photoBefore, photoDifferences);
const marks = (list: typeof rows) => Object.fromEntries(list.map((row) => [row.name, row.mark]));

describe("typeRows (TS25, TS27)", () => {
	it("lists the spec's types in its order, then those only the before spec declares", () => {
		expect(rows.map((row) => row.name)).toEqual([
			"Photo",
			"Variant",
			"PhotoPage",
			"Album",
			"UploadSession",
			"CreateUploadRequest",
			"ResizeOptions",
			"Error",
			"Thumbnail",
		]);
	});

	it("marks a type added, removed, changed when a difference sits in it, or the same", () => {
		expect(marks(rows)).toEqual({
			Photo: "changed",
			Variant: "added",
			PhotoPage: "changed",
			Album: "same",
			UploadSession: "added",
			CreateUploadRequest: "added",
			ResizeOptions: "added",
			Error: "same",
			Thumbnail: "removed",
		});
	});

	it("does not mark a type changed for a change in a type it uses", () => {
		// PhotoPage's items are Photos, which changed; PhotoPage is changed only by its own fields.
		const onlyPhoto = photoDifferences.filter(
			(difference) => !("shape" in difference.at) || difference.at.shape === "Photo",
		);
		expect(marks(typeRows(photoSpec, photoBefore, onlyPhoto)).PhotoPage).toBe("same");
	});

	it("marks nothing without a before spec", () => {
		const alone = typeRows(photoSpec, null, []);
		expect(alone.map((row) => row.mark)).toEqual(alone.map(() => "same"));
		expect(alone.every((row) => row.previous === null)).toBe(true);
	});

	it("carries each side's shape, the spec's description and a short summary", () => {
		const photo = rows.find((row) => row.name === "Photo")!;
		expect(photo.current).toBe(photoSpec.shapes.Photo);
		expect(photo.previous).toBe(photoBefore.shapes.Photo);
		expect(photo.description).toBe(photoSpec.types[0]!.description);
		expect(photo.summary).toBe("9 fields");
		const thumbnail = rows.find((row) => row.name === "Thumbnail")!;
		expect(thumbnail.current).toBeNull();
		expect(thumbnail.summary).toBe("1 field");

		const enumModel: ApiModel = {
			...photoSpec,
			shapes: { Status: scalar("string", { values: ["a", "b", "c"] }) },
			types: [{ name: "Status", description: null }],
		};
		expect(typeRows(enumModel, null, [])[0]!.summary).toBe("3 values");
	});
});

describe("filterTypes (TS27)", () => {
	it("matches every word of the text against the name, case ignored", () => {
		const names = (text: string) =>
			filterTypes(rows, { text, changedOnly: false }).map((row) => row.name);
		expect(names("photo")).toEqual(["Photo", "PhotoPage"]);
		expect(names("PHOTO page")).toEqual(["PhotoPage"]);
		expect(names("")).toHaveLength(9);
	});

	it("keeps only the types that differ with Changed only", () => {
		expect(filterTypes(rows, { text: "", changedOnly: true }).map((row) => row.name)).toEqual([
			"Photo",
			"Variant",
			"PhotoPage",
			"UploadSession",
			"CreateUploadRequest",
			"ResizeOptions",
			"Thumbnail",
		]);
	});
});

describe("usedBy (TS26)", () => {
	it("names each operation that uses a type directly, and the parts it uses it in", () => {
		expect(usedBy(photoSpec, "Photo")).toEqual([
			{ operation: "POST /uploads/{uploadId}/complete", parts: ["response:200"] },
			{ operation: "POST /photos", parts: ["response:201"] },
			{ operation: "GET /photos/{photoId}", parts: ["response:200"] },
			{ operation: "PATCH /photos/{photoId}", parts: ["response:200"] },
		]);
		expect(usedBy(photoSpec, "CreateUploadRequest")).toEqual([
			{ operation: "POST /uploads", parts: ["request"] },
		]);
	});

	it("leaves out an operation that reaches the type only through another type", () => {
		// GET /photos answers a PhotoPage, whose items are Photos.
		expect(usedBy(photoSpec, "Photo").map((use) => use.operation)).not.toContain("GET /photos");
		expect(usedBy(photoSpec, "Variant")).toEqual([]);
		expect(usedBy(photoSpec, "ResizeOptions")).toEqual([]);
	});

	it("finds a type inside a part's inline shape and in parameters", () => {
		const model: ApiModel = {
			...photoSpec,
			operations: [
				{
					...photoSpec.operations[0]!,
					parameters: {
						name: "Params",
						root: object([field("filter", named("Album"), { place: "query" })]),
					},
					request: null,
					responses: [
						{
							status: "200",
							label: null,
							description: null,
							body: {
								mediaType: "application/json",
								shape: { name: "Inline", root: object([field("albums", named("Album"))]) },
							},
						},
					],
				},
			],
		};
		expect(usedBy(model, "Album")).toEqual([
			{ operation: photoSpec.operations[0]!.key, parts: ["parameters", "response:200"] },
		]);
	});
});

describe("type names as links (TS28)", () => {
	const types = ["Photo", "PhotoPage", "upload_session"];

	it("finds a type's name as a word of its own, the longest name first", () => {
		const schema = typeSpellings(types, "schema");
		expect(linkPieces("(Photo | PhotoPage)[]", schema)).toEqual([
			{ text: "(", type: null },
			{ text: "Photo", type: "Photo" },
			{ text: " | ", type: null },
			{ text: "PhotoPage", type: "PhotoPage" },
			{ text: ")[]", type: null },
		]);
		expect(linkPieces("PhotoPages Photos", schema)).toEqual([
			{ text: "PhotoPages Photos", type: null },
		]);
	});

	it("spells a type as the Code view's declarations do", () => {
		const code = typeSpellings(types, "code");
		expect(linkPieces("  session: UploadSession;", code)).toEqual([
			{ text: "  session: ", type: null },
			{ text: "UploadSession", type: "upload_session" },
			{ text: ";", type: null },
		]);
		expect(linkPieces("upload_session", code)).toEqual([{ text: "upload_session", type: null }]);
	});

	it("leaves text alone when no type may be a link", () => {
		expect(linkPieces("Photo", new Map())).toEqual([{ text: "Photo", type: null }]);
	});
});
