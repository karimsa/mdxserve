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
	for (const name of [
		"photos-v1.yaml",
		"photos-v2.yaml",
		"common.yaml",
		"invites-v1.yaml",
		"invites-v2.yaml",
	])
		await fs.copyFile(path.join(FIXTURES, name), path.join(root, name));
	docPath = path.join(root, "doc.md");
	await fs.writeFile(
		docPath,
		[
			"# Photos API",
			"",
			'<ApiExplorer id="photos" interfaceType="http" spec="./photos-v2.yaml" before="./photos-v1.yaml" />',
			"",
			'<ApiExplorer id="plain" interfaceType="http" spec="./photos-v2.yaml" before={null} />',
			"",
			'<ApiExplorer id="broken" interfaceType="http" spec="./missing.yaml" />',
			"",
			'<ApiExplorer id="gone-before" interfaceType="http" spec="./photos-v2.yaml" before="./old.yaml" />',
			"",
			'<ApiExplorer id="untyped" spec="./photos-v2.yaml" />',
			"",
		].join("\n"),
	);
	await fs.writeFile(
		path.join(outside, "doc.md"),
		'<ApiExplorer id="x" interfaceType="http" spec="./a.yaml" />\n',
	);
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

describe("an ApiExplorer without an interfaceType (TS2)", () => {
	it("is read as an HTTP API", async () => {
		expect(await caller().getApiExplorer({ path: docPath, id: "untyped" })).toMatchObject({
			kind: "ok",
			spec: { interfaceType: "http" },
		});
	});

	it("gets the invalid-prop diagnostic any builtin gets for a missing required prop", async () => {
		const result = await caller({ isLoopback: true }).validateDoc({ path: docPath });
		expect(result.diagnostics.filter((diagnostic) => diagnostic.code === "invalid-prop")).toEqual([
			expect.objectContaining({
				severity: "error",
				line: 11,
				component: "ApiExplorer",
				prop: "interfaceType",
			}),
		]);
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

describe("an ApiExplorer of a code interface", () => {
	let codePath: string;

	beforeAll(async () => {
		await fs.writeFile(
			path.join(root, "odd.yaml"),
			[
				"openapi: 3.1.0",
				"info: { title: Odd, version: '1' }",
				"tags:",
				'  - { name: Store, description: "@struct\\n@class" }',
				"paths:",
				"  /Store/get:",
				"    get:",
				"      operationId: Store.get",
				"      tags: [Store]",
				"      responses: { '200': { description: Thing } }",
				"",
			].join("\n"),
		);
		codePath = path.join(root, "code.md");
		await fs.writeFile(
			codePath,
			[
				"# A code interface",
				"",
				'<ApiExplorer id="invites" interfaceType="code" spec="./invites-v2.yaml" before="./invites-v1.yaml" />',
				"",
				'<ApiExplorer id="odd" interfaceType="code" spec="./odd.yaml" before={null} />',
				"",
				'<ApiExplorer id="odd-http" interfaceType="http" spec="./odd.yaml" before={null} />',
				"",
			].join("\n"),
		);
	});

	it("answers the spec and the before spec read as code, compared", async () => {
		const result = await caller().getApiExplorer({ path: codePath, id: "invites" });
		if (result.kind !== "ok") throw new Error(result.kind);
		expect(result.spec.interfaceType).toBe("code");
		expect(result.before?.interfaceType).toBe("code");
		expect(result.spec.operations.map((operation) => operation.name)).toContain("invite");
		expect(result.before?.operations.map((operation) => operation.service)).toContain(
			"InviteService",
		);
		expect(result.differences).toContainEqual(
			expect.objectContaining({ id: "POST /InviteService/invite response:default:MailError" }),
		);
	});

	it("reads one file as code or as HTTP, as each block says", async () => {
		const code = await caller().getApiExplorer({ path: codePath, id: "odd" });
		const http = await caller().getApiExplorer({ path: codePath, id: "odd-http" });
		expect(code).toMatchObject({ spec: { tags: [{ name: "Store", kind: "struct" }] } });
		expect(http).toMatchObject({ spec: { tags: [{ name: "Store", kind: null }] } });
	});

	it("warns once per explorer that its spec does not follow the convention, naming each offender", async () => {
		const result = await caller({ isLoopback: true }).validateDoc({ path: codePath });
		const found = result.diagnostics.filter((diagnostic) => diagnostic.code.startsWith("api-"));
		expect(found).toEqual([
			expect.objectContaining({
				code: "api-spec-convention",
				severity: "warning",
				line: 5,
				component: "ApiExplorer",
				prop: "spec",
			}),
		]);
		expect(found[0]?.message).toContain("Store.get: it is a GET, not a POST.");
		expect(found[0]?.message).toContain("Tag Store has more than one kind annotation");
		expect(result.ok).toBe(true);
	});
});
