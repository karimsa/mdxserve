import { describe, expect, it } from "vitest";
import { chartRows, worksBothWays } from "../../api-explorer/compatibility-chart";
import { listOperations, versionsDiffer } from "../../api-explorer/operations";
import { describeDifference, releaseNotes, trailText } from "../../api-explorer/release-notes";
import { schemaRows } from "../../api-explorer/schema-tree";
import {
	API_EXPLORER_SETTINGS,
	DEFAULT_API_EXPLORER_SETTINGS,
	parseSetting,
} from "../../api-explorer/settings";
import {
	field,
	object,
	photoBefore,
	photoDifferences,
	photoSpec,
	photoVerdicts,
	scalar,
} from "./photo-api";

const rows = listOperations(photoSpec, photoBefore, photoVerdicts);
const everyOperation = new Set(rows.map((row) => row.key));

describe("settings", () => {
	it("default to Code, TypeScript, Diff and notes on (S55)", () => {
		expect(DEFAULT_API_EXPLORER_SETTINGS).toEqual({
			shapeView: "code",
			language: "typescript",
			side: "diff",
			compatibilityNotes: true,
		});
	});

	it("read a stored choice and fall back to the default on anything else", () => {
		expect(parseSetting("language", JSON.stringify("rust"))).toBe("rust");
		expect(parseSetting("language", JSON.stringify("cobol"))).toBe("typescript");
		expect(parseSetting("side", "not json")).toBe("diff");
		expect(parseSetting("compatibilityNotes", "false")).toBe(false);
		expect(parseSetting("shapeView", null)).toBe("code");
	});

	it("keep each setting under its own key", () => {
		const settingKeys = Object.values(API_EXPLORER_SETTINGS).map((setting) => setting.key);
		expect(new Set(settingKeys).size).toBe(4);
	});
});

describe("release notes", () => {
	it("put a difference that does both in the first two groups (S50)", () => {
		const groups = releaseNotes(photoDifferences, everyOperation);
		const takenAt = photoDifferences.find((difference) => difference.trail[0] === "takenAt")!;
		expect(groups.map((group) => group.kind)).toEqual(["breaks", "needs", "none"]);
		expect(groups[0]!.differences).toContain(takenAt);
		expect(groups[1]!.differences).toContain(takenAt);
		expect(groups[2]!.differences).not.toContain(takenAt);
	});

	it("keep only the differences that reach a shown operation", () => {
		const groups = releaseNotes(photoDifferences, new Set(["GET /albums"]));
		expect(groups).toEqual([]);
	});

	it("say a named shape's difference once, by the shape's name", () => {
		const takenAt = photoDifferences.find((difference) => difference.trail[0] === "takenAt")!;
		expect(describeDifference(takenAt, photoSpec, photoBefore)).toMatchObject({
			subject: "Photo.takenAt",
		});
		const page = photoDifferences.find((difference) => difference.trail[0] === "page")!;
		expect(describeDifference(page, photoSpec, photoBefore)).toEqual({
			subject: "page",
			text: "removed",
			place: "query parameter",
		});
	});

	it("write an array's items and alternatives in a trail", () => {
		expect(trailText(["variants", "[]", "url"])).toBe("variants[].url");
		expect(trailText(["value", "|0"])).toBe("value|1");
	});
});

describe("the compatibility chart", () => {
	const chart = chartRows(rows, photoDifferences);
	const row = (key: string) => chart.find((entry) => entry.row.key === key)!;

	it("says an old client never calls an added operation, and a new one breaks on an old server", () => {
		expect(row("POST /uploads").oldClientNewServer.kind).toBe("never-called");
		expect(row("POST /uploads").newClientOldServer.kind).toBe("breaks");
	});

	it("lists the differences behind a failure", () => {
		const verdict = row("GET /photos").oldClientNewServer;
		expect(
			verdict.kind === "breaks" && verdict.reasons.every((reason) => reason.breaksExistingClients),
		).toBe(true);
	});

	it("finds the operations that work both ways, which Changed only hides (S52)", () => {
		expect(worksBothWays(row("GET /albums"))).toBe(true);
		expect(worksBothWays(row("GET /photos"))).toBe(false);
	});
});

describe("the schema tree", () => {
	const listPhotos = photoSpec.operations.find((operation) => operation.key === "GET /photos")!;
	const listPhotosBefore = photoBefore.operations.find(
		(operation) => operation.key === "GET /photos",
	)!;
	const tree = schemaRows({
		before: { shape: listPhotosBefore.responses[0]!.body!.shape, shapes: photoBefore.shapes },
		after: { shape: listPhotos.responses[0]!.body!.shape, shapes: photoSpec.shapes },
		at: { operation: listPhotos.key, part: "response:200" },
		differences: photoDifferences,
	});

	it("marks each added, removed and changed field, inside named shapes too (S44)", () => {
		expect(tree.map((row) => [row.name, row.mark])).toEqual([
			["items", "same"],
			["total", "removed"],
			["nextCursor", "added"],
		]);
		const photo = tree[0]!.children;
		expect(photo.find((row) => row.name === "takenAt")).toMatchObject({
			mark: "changed",
			breaksExistingClients: true,
		});
		expect(photo.find((row) => row.name === "url")!.mark).toBe("removed");
	});

	it("draws limits, defaults and allowed values as facts", () => {
		const params = schemaRows({
			before: null,
			after: { shape: listPhotos.parameters!, shapes: photoSpec.shapes },
			at: { operation: listPhotos.key, part: "parameters" },
			differences: [],
		});
		expect(params.find((row) => row.name === "limit")!.facts).toEqual([
			"default 50",
			"≥ 1",
			"≤ 200",
		]);
		expect(params.every((row) => row.mark === "same")).toBe(true);
	});
});

describe("a part only one spec has, in the Schema view", () => {
	const at = { operation: "GET /albums", part: "parameters" as const };
	const side = {
		shape: {
			name: "ListAlbumsParams",
			root: object([field("limit", scalar("integer"), { place: "query" })]),
		},
		shapes: {},
	};
	const added = {
		id: "limit added",
		at,
		trail: ["limit"],
		kind: "added" as const,
		details: ["integer, optional"],
		inlineDetails: ["integer, optional"],
		breaksExistingClients: false,
		needsNewServer: true,
		reaches: [at.operation],
	};

	it("marks the rows of a part the spec added, with their notes", () => {
		const marked = schemaRows({
			before: null,
			after: side,
			at,
			differences: [added],
			comparing: true,
		});
		expect(marked).toEqual([
			expect.objectContaining({ name: "limit", mark: "added", needsNewServer: true }),
		]);
	});

	it("marks the rows of a part the spec removed", () => {
		const marked = schemaRows({ before: side, after: null, at, differences: [], comparing: true });
		expect(marked.map((row) => row.mark)).toEqual(["removed"]);
	});

	it("leaves a spec with no before spec unmarked", () => {
		const marked = schemaRows({ before: null, after: side, at, differences: [] });
		expect(marked.map((row) => row.mark)).toEqual(["same"]);
	});
});

describe("the two specs' names", () => {
	it("are their versions only when those differ", () => {
		expect(versionsDiffer(photoSpec, photoBefore)).toBe(true);
		expect(versionsDiffer(photoSpec, { ...photoBefore, version: photoSpec.version })).toBe(false);
		expect(versionsDiffer(photoSpec, null)).toBe(false);
	});
});
