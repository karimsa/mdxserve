import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCallerFactory } from "../../src/api/trpc.js";
import { appRouter, type AppRouter } from "../../src/api/router.js";
import type { ApiContext } from "../../src/api/trpc.js";
import { fixtureRegistry as registry } from "../fixtures/registry.js";
import { makeContext as buildContext } from "../helpers/context.js";

let fixtureDir: string;

beforeAll(async () => {
	fixtureDir = await fs.realpath(
		await fs.mkdtemp(path.join(os.tmpdir(), "mdxserve-api-router-test-")),
	);
	await fs.writeFile(
		path.join(fixtureDir, "good.md"),
		"# Good doc\n\nSome plain GFM content about widgets and gadgets.\n",
		"utf8",
	);
});

afterAll(async () => {
	await fs.rm(fixtureDir, { recursive: true, force: true });
});

function makeContext(overrides: Partial<ApiContext> = {}): ApiContext {
	return buildContext(fixtureDir, registry, overrides);
}

const createCaller = createCallerFactory(appRouter);

// Compile-time canary: if a procedure key is renamed or dropped from
// appRouter, this fails to typecheck rather than silently losing coverage.
const procedureKeys: Array<keyof AppRouter["_def"]["procedures"]> = [
	"getFolderListing",
	"getDocTree",
	"searchDocs",
	"moveDocsToTrash",
	"validateDoc",
	"getDocument",
	"getNodeSource",
	"saveDocNode",
	"listComponents",
	"getComponent",
	"listRoots",
	"addRoots",
	"removeRoots",
	"getDiagramSettings",
	"setDiagramSettings",
	"probeDiagramAgents",
	"listDiagramModels",
	"convertDiagram",
	"cancelDiagramConversion",
	"getDocComments",
	"addCommentThread",
	"addCommentReply",
	"editComment",
	"setCommentThreadResolved",
	"releaseDiagramSession",
	"beginDiagramImageUpload",
	"appendDiagramImageChunk",
	"finishDiagramImageUpload",
	"discardDiagramImage",
	"getServerInfo",
	"redeemPairing",
	"refreshSession",
	"endSession",
	"createPairing",
	"getPairingStatus",
	"listSessions",
	"openDocument",
	"revokeSessions",
	"rotateSigningKey",
	"getApiExplorer",
];

describe("procedure descriptions", () => {
	it("every procedure has a well-formed meta.description", () => {
		const procedures = appRouter._def.procedures as Record<
			string,
			{ meta?: { description?: string } }
		>;
		const names = Object.keys(procedures);
		expect(names.length).toBeGreaterThan(0);
		expect(names.sort()).toEqual([...procedureKeys].sort());
		for (const name of names) {
			const description = procedures[name].meta?.description;
			expect(description, `${name} description`).toBeTypeOf("string");
			expect(description!.length, `${name} description length`).toBeGreaterThanOrEqual(20);
			expect(description![0], `${name} description starts with a capital`).toBe(
				description![0].toUpperCase(),
			);
			expect(description!.endsWith("."), `${name} description ends with a period`).toBe(true);
		}
	});
});

describe("edit by node id", () => {
	it("getDocument, getNodeSource and saveDocNode agree on ids and versions", async () => {
		const abs = path.join(fixtureDir, "round-trip.md");
		const original = "# Title\n\nintro\n\n## Part\n\nbody\n";
		await fs.writeFile(abs, original, "utf8");
		const api = createCaller(makeContext());
		const { document, version } = await api.getDocument({ path: abs });
		const part = JSON.stringify(document.children).includes('"id":"part"');
		expect(part).toBe(true);
		const node = await api.getNodeSource({ path: abs, id: "part" });
		expect(node).toEqual({ markdown: "## Part\n\nbody", version });
		const saved = await api.saveDocNode({
			path: abs,
			id: "part",
			version,
			markdown: "## Part\n\nedited",
		});
		const written = "# Title\n\nintro\n\n## Part\n\nedited\n";
		expect(await fs.readFile(abs, "utf8")).toBe(written);
		expect((await api.getDocument({ path: abs })).version).toBe(saved.version);
	});
});

describe("same-origin guard", () => {
	it("rejects mutations from a mismatched Origin with FORBIDDEN, but not queries", async () => {
		const crossOrigin = makeContext({ origin: "http://evil.example", host: "127.0.0.1:4040" });
		await expect(
			createCaller(crossOrigin).validateDoc({ path: path.join(fixtureDir, "good.md") }),
		).rejects.toMatchObject({ code: "FORBIDDEN" });
		const tree = await createCaller(crossOrigin).getDocTree({});
		expect(tree.roots).toHaveLength(1);
	});

	it("accepts a matching Origin, an absent Origin, and rejects an unparsable one", async () => {
		const good = path.join(fixtureDir, "good.md");
		const matching = makeContext({ origin: "http://127.0.0.1:4040", host: "127.0.0.1:4040" });
		expect((await createCaller(matching).validateDoc({ path: good })).ok).toBe(true);
		const absent = makeContext({ host: "127.0.0.1:4040" });
		expect((await createCaller(absent).validateDoc({ path: good })).ok).toBe(true);
		const opaque = makeContext({ origin: "null", host: "127.0.0.1:4040" });
		await expect(createCaller(opaque).validateDoc({ path: good })).rejects.toMatchObject({
			code: "FORBIDDEN",
		});
	});
});

it("restricted policy blocks direct mutation callers even when their context claims loopback", async () => {
	const docPath = path.join(fixtureDir, "good.md");
	const api = createCaller(
		makeContext({
			permissions: "restricted",
			isLoopback: true,
			host: "127.0.0.1:4040",
			origin: "http://127.0.0.1:4040",
		}),
	);
	const before = await fs.readFile(docPath, "utf8");
	const source = await api.getDocument({ path: docPath });
	await expect(
		api.saveDocNode({
			path: docPath,
			id: "good-doc",
			version: source.version,
			markdown: "# Changed",
		}),
	).rejects.toMatchObject({ code: "FORBIDDEN" });
	await expect(api.moveDocsToTrash({ paths: [docPath] })).rejects.toMatchObject({
		code: "FORBIDDEN",
	});
	await expect(api.validateDoc({ path: docPath })).rejects.toMatchObject({ code: "FORBIDDEN" });
	await expect(api.getDiagramSettings({})).rejects.toMatchObject({ code: "FORBIDDEN" });
	expect(await fs.readFile(docPath, "utf8")).toBe(before);
});
