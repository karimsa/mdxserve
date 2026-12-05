import { describe, expect, it } from "vitest";
import {
	differenceCounts,
	filterOperations,
	groupByTag,
	hasBody,
	listOperations,
	openResponse,
	responseRows,
	tagChips,
} from "../../api-explorer/operations";
import { photoBefore, photoResultResponses, photoSpec, photoVerdicts } from "./photo-api";

const rows = listOperations(photoSpec, photoBefore, photoVerdicts);
const keys = (list: typeof rows) => list.map((row) => row.key);
const all = { text: "", tags: [], changedOnly: false };

describe("listOperations", () => {
	it("lists the spec's operations, then the removed ones", () => {
		expect(rows).toHaveLength(13);
		expect(rows.at(-1)!.key).toBe("GET /photos/{photoId}/download");
		expect(rows.at(-1)!.verdict!.status).toBe("removed");
	});

	it("gives no verdicts without a before spec", () => {
		expect(listOperations(photoSpec, null, null).every((row) => row.verdict === null)).toBe(true);
	});
});

describe("filterOperations", () => {
	it("matches the text against method, path and summary, case ignored", () => {
		expect(keys(filterOperations(rows, { ...all, text: "delete PHOTO" }))).toEqual([
			"DELETE /photos/{photoId}",
		]);
		expect(keys(filterOperations(rows, { ...all, text: "session" }))).toContain("POST /uploads");
	});

	it("joins the chosen tags with or", () => {
		const shown = filterOperations(rows, { ...all, tags: ["Uploads", "Albums"] });
		expect(shown).toHaveLength(7);
	});

	it("keeps only operations that differ with Changed only", () => {
		const shown = filterOperations(rows, { ...all, changedOnly: true });
		expect(keys(shown)).not.toContain("GET /albums");
		expect(shown).toHaveLength(10);
	});
});

describe("tags", () => {
	it("count the operations left by Changed only", () => {
		const changed = filterOperations(rows, { ...all, changedOnly: true });
		expect(tagChips(photoSpec, photoBefore, changed)).toEqual([
			{ name: "Uploads", count: 5 },
			{ name: "Photos", count: 5 },
			{ name: "Albums", count: 0 },
		]);
	});

	it("group the operations in the spec's tag order", () => {
		expect(groupByTag(photoSpec, photoBefore, rows).map((group) => group.name)).toEqual([
			"Uploads",
			"Photos",
			"Albums",
		]);
	});
});

describe("differenceCounts", () => {
	it("counts each operation once by its verdict", () => {
		expect(differenceCounts(photoVerdicts)).toEqual({
			added: 5,
			removed: 1,
			changed: 4,
			breakExistingClients: 5,
			needNewServer: 9,
		});
	});
});

describe("responseRows", () => {
	if (photoResultResponses.kind !== "ok") throw new Error("the fixture is an answer");
	const { spec, before, differences } = photoResultResponses;
	const find = (model: typeof spec, key: string) =>
		model.operations.find((operation) => operation.key === key) ?? null;
	const compared = { spec, before, differences: differences ?? [] };
	const readPhoto = "GET /photos/{photoId}";
	const responses = responseRows(
		readPhoto,
		find(spec, readPhoto),
		before ? find(before, readPhoto) : null,
		compared,
	);

	it("puts the 2xx responses first, then the rest in the spec's order, then the removed ones", () => {
		expect(responses.map((row) => row.status)).toEqual(["200", "404", "410", "500"]);
	});

	it("marks a response only one spec has as added or removed, and a changed body as changed", () => {
		expect(responses.map((row) => row.mark)).toEqual(["changed", "same", "added", "removed"]);
	});

	it("marks every response of an operation only one spec has", () => {
		const added = responseRows(readPhoto, find(spec, readPhoto), null, compared);
		expect(added.map((row) => row.mark)).toEqual(["added", "added", "added"]);
		const removed = responseRows(readPhoto, null, find(spec, readPhoto), compared);
		expect(removed.map((row) => row.mark)).toEqual(["removed", "removed", "removed"]);
	});

	it("marks nothing without a before spec", () => {
		const alone = responseRows(readPhoto, find(spec, readPhoto), null, {
			...compared,
			before: null,
		});
		expect(alone.map((row) => row.mark)).toEqual(["same", "same", "same"]);
	});

	it("marks a response whose body reaches a changed shape as changed", () => {
		const listPhotos = "GET /photos";
		const listed = responseRows(
			listPhotos,
			find(spec, listPhotos),
			before ? find(before, listPhotos) : null,
			compared,
		);
		expect(listed.map((row) => [row.status, row.mark])).toEqual([["200", "changed"]]);
	});

	it("knows which rows have a body to open", () => {
		expect(responses.map((row) => hasBody(row))).toEqual([true, true, false, true]);
	});
});

describe("openResponse", () => {
	if (photoResultResponses.kind !== "ok") throw new Error("the fixture is an answer");
	const { spec } = photoResultResponses;
	const readPhoto = spec.operations.find((operation) => operation.key === "GET /photos/{photoId}")!;
	const compared = { spec, before: null, differences: [] };
	const responses = responseRows(readPhoto.key, readPhoto, null, compared);

	it("opens the first row with a body before the reader picks one", () => {
		expect(openResponse(responses, undefined)).toBe("200");
		const bodiless = responses.map((row) => ({ ...row, current: { ...row.current!, body: null } }));
		expect(openResponse(bodiless, undefined)).toBeNull();
	});

	it("keeps the reader's pick, and none open once they closed it", () => {
		expect(openResponse(responses, "404")).toBe("404");
		expect(openResponse(responses, null)).toBeNull();
	});

	it("ignores a pick that cannot be opened", () => {
		expect(openResponse(responses, "410")).toBe("200");
		expect(openResponse(responses, "999")).toBe("200");
	});
});
