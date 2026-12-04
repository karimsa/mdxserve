import { describe, expect, it } from "vitest";
import {
	differenceCounts,
	filterOperations,
	groupByTag,
	listOperations,
	tagChips,
} from "../../api-explorer/operations";
import { photoBefore, photoSpec, photoVerdicts } from "./photo-api";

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
