import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { appRouter } from "../../src/api/router.js";
import { createCallerFactory, type ApiContext } from "../../src/api/trpc.js";
import { apiExplorerResultSchema } from "../../src/api-specs/model.js";
import { builtinRegistry } from "../helpers/components.js";
import { makeContext as buildContext } from "../helpers/context.js";

const FIXTURES = path.join(import.meta.dirname, "../fixtures/api-specs");

let root: string;
let outside: string;
let docPath: string;

beforeAll(async () => {
	root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "mdxserve-api-specs-ctl-")));
	outside = await fs.realpath(
		await fs.mkdtemp(path.join(os.tmpdir(), "mdxserve-api-specs-ctl-out-")),
	);
	for (const name of ["photos-v1.yaml", "photos-v2.yaml", "common.yaml"])
		await fs.copyFile(path.join(FIXTURES, name), path.join(root, name));
	docPath = path.join(root, "doc.md");
	await fs.writeFile(
		docPath,
		[
			"# Photos API",
			"",
			'<ApiExplorer id="photos" spec="./photos-v2.yaml" before="./photos-v1.yaml" />',
			"",
			'<ApiExplorer id="plain" spec="./photos-v2.yaml" before={null} />',
			"",
			'<ApiExplorer id="broken" spec="./missing.yaml" />',
			"",
			'<ApiExplorer id="gone-before" spec="./photos-v2.yaml" before="./old.yaml" />',
			"",
		].join("\n"),
	);
	await fs.writeFile(path.join(outside, "doc.md"), '<ApiExplorer id="x" spec="./a.yaml" />\n');
});

afterAll(async () => {
	await fs.rm(root, { recursive: true, force: true });
	await fs.rm(outside, { recursive: true, force: true });
});

const createCaller = createCallerFactory(appRouter);

function caller(overrides: Partial<ApiContext> = {}) {
	return createCaller(buildContext(root, builtinRegistry, overrides));
}

describe("getApiExplorer", () => {
	it("answers the model, the before model, the differences and the verdicts", async () => {
		const result = await caller().getApiExplorer({ path: docPath, id: "photos" });
		expect(apiExplorerResultSchema.parse(result)).toEqual(result);
		expect(result).toMatchObject({ kind: "ok", beforeLabel: "./photos-v1.yaml" });
		if (result.kind !== "ok") return;
		expect(result.spec.title).toBe("Photo Library API");
		expect(result.differences?.length).toBeGreaterThan(0);
		expect(result.operations?.length).toBe(7);
	});

	it("answers the spec alone when the block turns the before spec off", async () => {
		expect(await caller().getApiExplorer({ path: docPath, id: "plain" })).toMatchObject({
			kind: "ok",
			before: null,
			differences: null,
			operations: null,
		});
	});

	it("answers no-block for an id with no ApiExplorer", async () => {
		expect(await caller().getApiExplorer({ path: docPath, id: "nope" })).toEqual({
			kind: "no-block",
		});
	});

	it("answers spec-unavailable, as a result and not an error, for a spec it cannot show", async () => {
		expect(await caller().getApiExplorer({ path: docPath, id: "broken" })).toMatchObject({
			kind: "spec-unavailable",
			reason: "missing",
		});
	});

	it("answers before: null for a before spec it cannot read", async () => {
		expect(await caller().getApiExplorer({ path: docPath, id: "gone-before" })).toMatchObject({
			kind: "ok",
			before: null,
		});
	});

	it("gives a document the caller may not read the error getDocument gives", async () => {
		const outsideDoc = path.join(outside, "doc.md");
		await expect(caller().getDocument({ path: outsideDoc })).rejects.toMatchObject({
			code: "NOT_FOUND",
		});
		await expect(caller().getApiExplorer({ path: outsideDoc, id: "x" })).rejects.toMatchObject({
			code: "NOT_FOUND",
		});
	});

	it("needs a paired device", async () => {
		await expect(
			caller({ caller: { kind: "anonymous", reason: "missing" } }).getApiExplorer({
				path: docPath,
				id: "photos",
			}),
		).rejects.toMatchObject({ code: "UNAUTHORIZED" });
	});

	it("takes no file path from the caller, only a document and a block id (S24)", async () => {
		await expect(
			caller().getApiExplorer({
				path: docPath,
				id: "photos",
				spec: "/etc/passwd",
			} as unknown as { path: string; id: string }),
		).resolves.toMatchObject({ kind: "ok", beforeLabel: "./photos-v1.yaml" });
	});
});

describe("validateDoc with ApiExplorer blocks", () => {
	it("reports the spec diagnostics on the block's line", async () => {
		const result = await caller({ isLoopback: true }).validateDoc({ path: docPath });
		const found = result.diagnostics.filter((diagnostic) => diagnostic.code.startsWith("api-"));
		expect(found).toEqual([
			expect.objectContaining({
				code: "api-spec-missing",
				severity: "error",
				line: 7,
				component: "ApiExplorer",
				prop: "spec",
			}),
			expect.objectContaining({
				code: "api-before-unavailable",
				severity: "warning",
				line: 9,
				prop: "before",
			}),
		]);
		expect(result.ok).toBe(false);
	});
});
