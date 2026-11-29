import { describe, expect, it } from "vitest";
import {
	classifyLines,
	createSearchIndex,
	indexedDoc,
	searchCorpus,
	type CorpusDoc,
} from "../search";

/** A corpus as the app's sample server holds it: each document's lines, and a target per line. */
const DOCS: Record<
	string,
	{ title: string; label: string; lines: string[]; targets: (string | null)[] }
> = {
	"/r/guide.md": {
		title: "Guide",
		label: "docs/guide.md",
		lines: [
			"# Guide",
			"",
			"A note about widgets.",
			"",
			"## Setup",
			"",
			"Install the **widget** tool.",
		],
		targets: [null, null, "guide", null, "setup", null, "setup"],
	},
	"/r/nested/deep/05-nested-page.md": {
		title: "Nested",
		label: "docs/nested/deep/05-nested-page.md",
		lines: ["# Nested", "", "```sh", "# not a heading", "```", "", "Plain [link](./x.md) text."],
		targets: [null, null, null, null, null, null, null],
	},
	"/r/empty.md": { title: "empty.md", label: "docs/empty.md", lines: [""], targets: [null] },
};
const ORDER = Object.keys(DOCS);

function run(rawQuery: string, gone: ReadonlySet<string> = new Set()) {
	const index = createSearchIndex();
	const read = (id: string): CorpusDoc | undefined => {
		const doc = DOCS[id];
		if (!doc || gone.has(id)) return undefined;
		return { title: doc.title, label: doc.label, classified: classifyLines(doc.lines) };
	};
	// The index still holds a document that is gone, as the server's does until its next sync.
	for (const [id, doc] of Object.entries(DOCS))
		index.add(indexedDoc(id, doc.title, doc.label, classifyLines(doc.lines)));
	return searchCorpus({
		index,
		rawQuery,
		order: ORDER.filter((id) => !gone.has(id)),
		read,
		targetFor: (id, bodyIndex) => (bodyIndex === null ? null : DOCS[id].targets[bodyIndex]),
	});
}

describe("classifyLines", () => {
	it("drops the first h1, strips heading markers, and keeps fenced lines as body", () => {
		expect(classifyLines(["# T", "## A", "```", "# c", "```", "# Second h1", "text"])).toEqual({
			headings: ["A", "Second h1"],
			body: ["```", "# c", "```", "text"],
			headingIndexes: [1, 5],
			bodyIndexes: [2, 3, 4, 6],
		});
	});
});

describe("searchCorpus", () => {
	it("excerpts the matching heading first and targets its line", () => {
		expect(run("setup")).toEqual([
			{
				path: "/r/guide.md",
				label: "docs/guide.md",
				title: "Guide",
				excerpt: "Setup",
				terms: ["setup"],
				score: expect.any(Number),
				targetId: "setup",
			},
		]);
	});

	it("excerpts a body line without its Markdown", () => {
		const [result] = run("tool");
		expect(result.excerpt).toBe("Install the widget tool.");
		expect(result.targetId).toBe("setup");
		expect(run("link")[0].excerpt).toBe("Plain link text.");
	});

	it("matches path segments, by prefix", () => {
		expect(run("nested-page").map((result) => result.path)).toEqual([
			"/r/nested/deep/05-nested-page.md",
		]);
		expect(run("dee").map((result) => result.path)).toEqual(["/r/nested/deep/05-nested-page.md"]);
	});

	it("does not take a commented line in code for a heading", () => {
		const [result] = run("heading");
		expect(result.excerpt).toBe("# not a heading");
	});

	it("lists documents in order for an empty query, with their first line", () => {
		expect(
			run("  ").map((result) => [result.path, result.excerpt, result.score, result.targetId]),
		).toEqual([
			["/r/guide.md", "A note about widgets.", 1, null],
			["/r/nested/deep/05-nested-page.md", "sh", 1, null],
			["/r/empty.md", "", 1, null],
		]);
	});

	it("leaves out a document its reader no longer has", () => {
		expect(run("widgets", new Set(["/r/guide.md"]))).toEqual([]);
		expect(run("", new Set(["/r/guide.md"])).map((result) => result.path)).not.toContain(
			"/r/guide.md",
		);
	});
});
