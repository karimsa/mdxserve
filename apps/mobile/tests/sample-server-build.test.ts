// The sample server's data generator (scripts/sample-server/build.mts), run as metro.config.js
// runs it, into a folder of its own.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";

const appRoot = path.resolve(__dirname, "..");
const repoRoot = path.resolve(appRoot, "../..");
const script = path.join(appRoot, "scripts/sample-server/build.mts");

let out: string;

function generate(into: string, ...flags: string[]): void {
	execFileSync(process.execPath, [require.resolve("tsx/cli"), script, "--out", into, ...flags], {
		stdio: "pipe",
	});
}

function read<Value>(file: string): Value {
	return JSON.parse(fs.readFileSync(path.join(out, file), "utf8")) as Value;
}

interface Manifest {
	format: number;
	treeSchemaVersion: number;
	serverVersion: string;
	mermaidVersion: string;
	edition: string;
	roots: { name: string; file: string; development: boolean }[];
}

interface RootData {
	root: { name: string; dir: string };
	listings: Record<
		string,
		{ path: string; rootDir: string; entries: { name: string; isDoc: boolean }[] }
	>;
	documents: Record<string, { document: { schemaVersion: number }; version: string }>;
	sources: Record<string, Record<string, string>>;
	comments: Record<string, { threads: { id: string }[] }>;
	search: { path: string; label: string; title: string; targets: (string | null)[] }[];
}

beforeAll(() => {
	out = fs.mkdtempSync(path.join(os.tmpdir(), "sample-server-build-"));
	generate(out, "--force");
}, 60_000);

afterAll(() => {
	fs.rmSync(out, { recursive: true, force: true });
});

describe("the sample server's generated data", () => {
	it("has a manifest the app can check", () => {
		const manifest = read<Manifest>("manifest.json");
		expect(manifest).toMatchObject({
			format: 1,
			treeSchemaVersion: 1,
			serverVersion: expect.stringMatching(/^\d+\.\d+\.\d+/),
			mermaidVersion: "10.9.8",
			edition: expect.stringMatching(/^sha256:[0-9a-f]{64}$/),
		});
		expect(manifest.roots).toEqual([
			{ name: "Examples", file: "examples", development: false },
			{ name: "Developer checks", file: "checks", development: true },
		]);
	});

	it("serves the examples, less the diagram authoring page, with Start here", () => {
		const examples = read<RootData>("examples.json");
		expect(examples.root).toEqual({ name: "Examples", dir: "/sample/Examples" });
		const documents = Object.keys(examples.documents);
		expect(documents).toContain("/sample/Examples/00-start-here.md");
		expect(documents).toContain("/sample/Examples/01-example-plan.mdx");
		expect(documents).toContain("/sample/Examples/01-markdown.md");
		expect(documents).toContain("/sample/Examples/nested/deep/05-nested-page.md");
		expect(documents.some((document) => document.includes("08-diagram-authoring"))).toBe(false);
		const names = examples.listings["/sample/Examples"].entries.map((entry) => entry.name);
		expect(names).toContain("notes.txt");
		expect(names).not.toContain("08-diagram-authoring.md");
		for (const document of Object.values(examples.documents))
			expect(document.document.schemaVersion).toBe(1);
	});

	it("keeps the developer checks in their own file, out of the examples (S15)", () => {
		const checks = read<RootData>("checks.json");
		expect(checks.root).toEqual({ name: "Developer checks", dir: "/sample/Developer checks" });
		expect(Object.keys(checks.documents).sort()).toEqual([
			"/sample/Developer checks/api-explorer.mdx",
			"/sample/Developer checks/code.md",
			"/sample/Developer checks/diagrams.md",
			"/sample/Developer checks/selection.md",
			"/sample/Developer checks/tables.mdx",
			"/sample/Developer checks/variants.mdx",
		]);
		const examples = fs.readFileSync(path.join(out, "examples.json"), "utf8");
		expect(examples).not.toContain("Developer checks");
		expect(examples).not.toContain("Broken on purpose");
		expect(fs.readFileSync(path.join(out, "checks.json"), "utf8")).toContain("Broken on purpose");
	});

	it("keeps every path under /sample and names no folder of the machine that built it (S14)", () => {
		const text = fs.readFileSync(path.join(out, "examples.json"), "utf8");
		for (const local of [repoRoot, os.tmpdir(), fs.realpathSync(os.tmpdir()), os.homedir()])
			expect(text).not.toContain(local);
		const examples = read<RootData>("examples.json");
		for (const key of [...Object.keys(examples.listings), ...Object.keys(examples.documents)])
			expect(key.startsWith("/sample/Examples")).toBe(true);
	});

	it("records the source of each task box's owner and the seeded thread", () => {
		const examples = read<RootData>("examples.json");
		expect(examples.sources["/sample/Examples/00-start-here.md"]["try-these"]).toContain(
			"- [ ] Tick this box",
		);
		expect(Object.keys(examples.sources["/sample/Examples/01-markdown.md"])).not.toHaveLength(0);
		expect(
			examples.comments["/sample/Examples/00-start-here.md"].threads.map((thread) => thread.id),
		).toEqual(["welcome"]);
	});

	it("writes a search entry for every document", () => {
		const examples = read<RootData>("examples.json");
		expect(examples.search.map((entry) => entry.path).sort()).toEqual(
			Object.keys(examples.documents).sort(),
		);
		const start = examples.search.find((entry) => entry.title === "Start here");
		expect(start?.label).toBe("Examples/00-start-here.md");
		expect(start?.targets).toContain("try-these");
	});

	it("bundles each image a document shows", () => {
		const assets = fs.readFileSync(path.join(out, "assets.js"), "utf8");
		for (const image of ["assets/logo.png", "assets/reader-light.jpg"]) {
			expect(assets).toContain(`"/sample/Examples/${image}": require("./files/Examples/${image}")`);
			expect(fs.existsSync(path.join(out, "files/Examples", image))).toBe(true);
		}
		const examples = fs.readFileSync(path.join(out, "examples.json"), "utf8");
		expect(examples).toContain(
			"/__mdxserve/getAsset?path=%2Fsample%2FExamples%2Fassets%2Flogo.png",
		);
	});

	it("gives the same bytes and edition on a second run", () => {
		const again = fs.mkdtempSync(path.join(os.tmpdir(), "sample-server-build-"));
		try {
			generate(again, "--force");
			for (const file of ["manifest.json", "examples.json", "checks.json", "assets.js"])
				expect(fs.readFileSync(path.join(again, file), "utf8")).toBe(
					fs.readFileSync(path.join(out, file), "utf8"),
				);
		} finally {
			fs.rmSync(again, { recursive: true, force: true });
		}
	}, 60_000);

	it("skips the work when nothing changed", () => {
		const before = fs.statSync(path.join(out, "examples.json")).mtimeMs;
		generate(out);
		expect(fs.statSync(path.join(out, "examples.json")).mtimeMs).toBe(before);
	}, 60_000);
});
