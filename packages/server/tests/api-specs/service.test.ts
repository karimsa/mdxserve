import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApiSpecsService, type ExploreResult } from "../../src/api-specs/service.js";
import type { GitRunner } from "../../src/api-specs/git.js";
import { splitBefore } from "../../src/api-specs/source.js";
import { DocsService } from "../../src/docs/service.js";
import { DocumentService } from "../../src/document/service.js";
import { assetUrl } from "../../src/assets/url.js";
import { RootsService } from "../../src/roots/service.js";
import { builtinRegistry } from "../helpers/components.js";

const FIXTURES = path.join(import.meta.dirname, "../fixtures/api-specs");

let root: string;
let outside: string;

beforeEach(async () => {
	root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "mdxserve-api-specs-")));
	outside = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "mdxserve-api-specs-out-")));
	for (const name of ["photos-v1.yaml", "photos-v2.yaml", "common.yaml"])
		await fs.copyFile(path.join(FIXTURES, name), path.join(root, name));
});

afterEach(async () => {
	await fs.rm(root, { recursive: true, force: true });
	await fs.rm(outside, { recursive: true, force: true });
});

function service(git?: GitRunner): ApiSpecsService {
	const roots = new RootsService(root, os.homedir(), [root]);
	return new ApiSpecsService(roots, new DocsService(roots, builtinRegistry), builtinRegistry, git);
}

/** Write `doc.md` holding one `<ApiExplorer id="api">` with `attributes`, and return its path. */
async function doc(attributes: string, name = "doc.md"): Promise<string> {
	const abs = path.join(root, name);
	await fs.writeFile(
		abs,
		`# Doc\n\nIntro.\n\n<ApiExplorer id="api" interfaceType="http" ${attributes} />\n`,
		"utf8",
	);
	return abs;
}

function runGit(...args: string[]): string {
	return execFileSync(
		"git",
		[
			"-c",
			"user.name=Test",
			"-c",
			"user.email=test@example.com",
			"-c",
			"commit.gpgsign=false",
			...args,
		],
		{ cwd: root, encoding: "utf8" },
	);
}

function ok(result: ExploreResult) {
	if (result.kind !== "ok") throw new Error(`expected ok, got ${JSON.stringify(result)}`);
	return result;
}

/** The diagnostics `checkDocument` gives the document at `abs`, as a validator would ask. */
async function diagnostics(subject: ApiSpecsService, abs: string) {
	const { tree } = new DocumentService(builtinRegistry, assetUrl).parse(
		await fs.readFile(abs, "utf8"),
		abs,
	);
	return subject.checkDocument(abs, tree);
}

describe("splitBefore (S4)", () => {
	it("takes the text after the last @ as the ref when no file exists at the whole value", () => {
		expect(splitBefore("./openapi.yaml@main", false)).toEqual({
			path: "./openapi.yaml",
			ref: "main",
		});
		expect(splitBefore("./a@b/openapi.yaml@v1.2", false)).toEqual({
			path: "./a@b/openapi.yaml",
			ref: "v1.2",
		});
	});

	it("takes the whole value as the file when a file exists there, or there is no @", () => {
		expect(splitBefore("./old@v1.yaml", true)).toEqual({ path: "./old@v1.yaml", ref: null });
		expect(splitBefore("./old.yaml", false)).toEqual({ path: "./old.yaml", ref: null });
	});
});

describe("ApiSpecsService.explore", () => {
	it("compares the spec with a before spec given as a file", async () => {
		const abs = await doc('spec="./photos-v2.yaml" before="./photos-v1.yaml"');
		const result = ok(await service().explore(abs, "api", false));
		expect(result.spec.version).toBe("2.0.0");
		expect(result.before?.version).toBe("1.4.0");
		expect(result.beforeLabel).toBe("./photos-v1.yaml");
		const statuses = (result.operations ?? []).map((verdict) => verdict.status);
		expect(statuses.filter((status) => status === "added")).toHaveLength(1);
		expect(statuses.filter((status) => status === "removed")).toHaveLength(1);
		expect(statuses.filter((status) => status === "changed")).toHaveLength(5);
	});

	it("marks the fixture's differences as the table says", async () => {
		const abs = await doc('spec="./photos-v2.yaml" before="./photos-v1.yaml"');
		const { differences } = ok(await service().explore(abs, "api", false));
		const notes = Object.fromEntries(
			(differences ?? []).map((difference) => [
				difference.id,
				`${difference.breaksExistingClients ? "←" : ""}${difference.needsNewServer ? "→" : ""}`,
			]),
		);
		expect(notes).toEqual({
			"GET /photos parameters limit": "→",
			"GET /photos parameters cursor": "→",
			"GET /photos parameters sort": "←",
			"GET /photos parameters page": "←",
			"GET /photos/{photoId} operation": "",
			"GET /photos/{photoId} response:410": "",
			"POST /albums/{albumId}/photos operation": "→",
			"GET /albums/{albumId} operation": "",
			"GET /photos/{photoId}/thumbnail operation": "←",
			"shape Photo width": "←",
			"shape Photo takenAt": "←",
			"shape Photo status": "←",
			"shape Photo legacyUrl": "←",
			"shape UploadPhotoRequest albumId": "←",
			"shape UploadPhotoRequest title": "←→",
			"shape UploadPhotoRequest caption": "←",
			"shape Album photoCount": "←→",
			// A declared type no operation names (Photo merges it): it reaches nothing, so no note.
			"shape PhotoBase width": "",
		});
		const base = differences?.find((difference) => difference.id === "shape PhotoBase width");
		expect(base?.reaches).toEqual([]);
		const photo = differences?.find((difference) => difference.id === "shape Photo width");
		expect(photo?.reaches).toEqual(["GET /photos", "POST /photos", "GET /photos/{photoId}"]);
	});

	it("shows the comparison when a given before spec does not differ (S7)", async () => {
		const abs = await doc('spec="./photos-v1.yaml" before="./photos-v1.yaml"');
		const result = ok(await service().explore(abs, "api", false));
		expect(result.before).not.toBeNull();
		expect(result.differences).toEqual([]);
		expect(result.operations?.every((verdict) => verdict.status === "same")).toBe(true);
	});

	it("draws the spec alone with before={null}", async () => {
		const abs = await doc('spec="./photos-v2.yaml" before={null}');
		expect(ok(await service().explore(abs, "api", false))).toMatchObject({
			before: null,
			beforeLabel: null,
			differences: null,
			operations: null,
		});
	});

	it("answers no-block for an id the document has no ApiExplorer under", async () => {
		const abs = await doc('spec="./photos-v2.yaml"');
		expect(await service().explore(abs, "other", false)).toEqual({ kind: "no-block" });
	});

	it("answers not-found for a document outside every root", async () => {
		const abs = path.join(outside, "doc.md");
		await fs.writeFile(abs, '<ApiExplorer id="api" interfaceType="http" spec="./a.yaml" />\n');
		expect((await service().explore(abs, "api", false)).kind).toBe("not-found");
	});

	describe("the interface type (TS2, TS4)", () => {
		it("reads a block whose interfaceType is missing or not one of its values as an HTTP API", async () => {
			const subject = service();
			for (const attribute of ["", 'interfaceType="grpc"', "interfaceType={1}"]) {
				const abs = path.join(root, "doc.md");
				await fs.writeFile(abs, `<ApiExplorer id="api" ${attribute} spec="./photos-v2.yaml" />\n`);
				expect(ok(await subject.explore(abs, "api", false)).spec.interfaceType).toBe("http");
				// The prop check reports it (invalid-prop); the spec check adds nothing.
				expect(await diagnostics(subject, abs)).toEqual([]);
			}
		});

		it("puts the interface type on the spec and on the before spec", async () => {
			const abs = path.join(root, "doc.md");
			await fs.writeFile(
				abs,
				'<ApiExplorer id="api" interfaceType="code" spec="./photos-v2.yaml" before="./photos-v1.yaml" />\n',
			);
			const result = ok(await service().explore(abs, "api", false));
			expect(result.spec.interfaceType).toBe("code");
			expect(result.before?.interfaceType).toBe("code");
		});

		it("keeps one file read as http apart from the same file read as code", async () => {
			const subject = service();
			const abs = path.join(root, "doc.md");
			const write = (interfaceType: string) =>
				fs.writeFile(
					abs,
					`<ApiExplorer id="api" interfaceType="${interfaceType}" spec="./photos-v2.yaml" before={null} />\n`,
				);
			await write("http");
			expect(ok(await subject.explore(abs, "api", false)).spec.interfaceType).toBe("http");
			await write("code");
			expect(ok(await subject.explore(abs, "api", false)).spec.interfaceType).toBe("code");
			await write("http");
			expect(ok(await subject.explore(abs, "api", false)).spec.interfaceType).toBe("http");
		});
	});

	describe("a spec that cannot be shown (S14)", () => {
		it("is missing", async () => {
			const abs = await doc('spec="./nope.yaml"');
			expect(await service().explore(abs, "api", false)).toMatchObject({
				kind: "spec-unavailable",
				reason: "missing",
				message: expect.stringContaining('"./nope.yaml"'),
			});
		});

		it("is outside the document's root", async () => {
			await fs.copyFile(path.join(FIXTURES, "photos-v1.yaml"), path.join(outside, "spec.yaml"));
			const abs = await doc(`spec="../${path.basename(outside)}/spec.yaml"`);
			expect(await service().explore(abs, "api", false)).toMatchObject({
				kind: "spec-unavailable",
				reason: "outside-root",
			});
		});

		it("is outside the root through a symlink", async () => {
			await fs.copyFile(path.join(FIXTURES, "photos-v1.yaml"), path.join(outside, "spec.yaml"));
			await fs.symlink(path.join(outside, "spec.yaml"), path.join(root, "linked.yaml"));
			const abs = await doc('spec="./linked.yaml"');
			expect(await service().explore(abs, "api", false)).toMatchObject({
				kind: "spec-unavailable",
				reason: "outside-root",
			});
		});

		it("is in a hidden folder on a restricted server", async () => {
			await fs.mkdir(path.join(root, ".specs"));
			await fs.copyFile(path.join(FIXTURES, "photos-v1.yaml"), path.join(root, ".specs/a.yaml"));
			const abs = await doc('spec="./.specs/a.yaml"');
			expect((await service().explore(abs, "api", false)).kind).toBe("ok");
			expect(await service().explore(abs, "api", true)).toMatchObject({
				kind: "spec-unavailable",
				reason: "outside-root",
			});
		});

		it("is over 5 MB (S12)", async () => {
			await fs.writeFile(
				path.join(root, "huge.yaml"),
				`openapi: 3.0.0\n#${"x".repeat(5 * 1024 * 1024)}\n`,
			);
			const abs = await doc('spec="./huge.yaml"');
			expect(await service().explore(abs, "api", false)).toMatchObject({
				kind: "spec-unavailable",
				reason: "too-large",
			});
		});

		it("is neither JSON nor YAML, or not a spec", async () => {
			await fs.writeFile(path.join(root, "bad.yaml"), "a: [\n");
			await fs.writeFile(path.join(root, "list.yaml"), "- just\n- a list\n");
			await fs.writeFile(
				path.join(root, "loop.yaml"),
				"openapi: 3.0.3\nloop: &loop\n  again: *loop\n",
			);
			for (const name of ["bad.yaml", "list.yaml", "loop.yaml"]) {
				const abs = await doc(`spec="./${name}"`);
				expect(await service().explore(abs, "api", false)).toMatchObject({
					kind: "spec-unavailable",
					reason: "unparseable",
				});
			}
		});

		it("is Swagger 2.0", async () => {
			await fs.writeFile(path.join(root, "swagger.json"), '{"swagger":"2.0","paths":{}}');
			const abs = await doc('spec="./swagger.json"');
			expect(await service().explore(abs, "api", false)).toMatchObject({
				kind: "spec-unavailable",
				reason: "unsupported-format",
			});
		});
	});

	it("draws the explorer with no before spec when a given one cannot be read (S15)", async () => {
		const abs = await doc('spec="./photos-v2.yaml" before="./nope.yaml"');
		expect(ok(await service().explore(abs, "api", false))).toMatchObject({
			before: null,
			differences: null,
		});
	});

	it("leaves a $ref to a file outside the root as any", async () => {
		await fs.writeFile(path.join(outside, "secret.yaml"), "Secret: { type: string }\n");
		await fs.writeFile(
			path.join(root, "spec.yaml"),
			`openapi: 3.1.0
info: { title: T, version: "1" }
paths:
  /a:
    get:
      responses:
        "200":
          description: ok
          content:
            application/json:
              schema: { $ref: "../${path.basename(outside)}/secret.yaml#/Secret" }
`,
		);
		const abs = await doc('spec="./spec.yaml"');
		const result = ok(await service().explore(abs, "api", false));
		expect(result.spec.operations[0].responses[0].body?.shape.root).toEqual({ kind: "any" });
	});

	it("reads the spec again once it changes on disk", async () => {
		const abs = await doc('spec="./spec.yaml" before={null}');
		await fs.copyFile(path.join(root, "photos-v1.yaml"), path.join(root, "spec.yaml"));
		const subject = service();
		expect(ok(await subject.explore(abs, "api", false)).spec.version).toBe("1.4.0");
		await fs.copyFile(path.join(root, "photos-v2.yaml"), path.join(root, "spec.yaml"));
		expect(ok(await subject.explore(abs, "api", false)).spec.version).toBe("2.0.0");
	});

	it("reads a spec again once a file its $refs named appears", async () => {
		const abs = await doc('spec="./photos-v1.yaml" before={null}');
		await fs.rename(path.join(root, "common.yaml"), path.join(root, "common.bak"));
		const subject = service();
		expect(ok(await subject.explore(abs, "api", false)).spec.shapes.Error).toBeUndefined();
		await fs.rename(path.join(root, "common.bak"), path.join(root, "common.yaml"));
		expect(ok(await subject.explore(abs, "api", false)).spec.shapes.Error).toBeDefined();
	});
});

describe("ApiSpecsService.documentsNaming (S25)", () => {
	it("names the documents whose blocks named or read a file", async () => {
		const abs = await doc('spec="./photos-v2.yaml" before="./photos-v1.yaml"');
		const other = await doc('spec="./missing.yaml"', "other.md");
		const subject = service();
		await subject.explore(abs, "api", false);
		await subject.explore(other, "api", false);
		expect(subject.documentsNaming(path.join(root, "photos-v2.yaml"))).toEqual([abs]);
		expect(subject.documentsNaming(path.join(root, "photos-v1.yaml"))).toEqual([abs]);
		expect(subject.documentsNaming(path.join(root, "common.yaml"))).toEqual([abs]);
		expect(subject.documentsNaming(path.join(root, "missing.yaml"))).toEqual([other]);
		expect(subject.documentsNaming(path.join(root, "unrelated.yaml"))).toEqual([]);
	});

	it("forgets a block the document no longer has, and a document that is gone", async () => {
		const abs = await doc('spec="./photos-v2.yaml" before={null}');
		const spec = path.join(root, "photos-v2.yaml");
		const subject = service();
		await subject.explore(abs, "api", false);
		expect(subject.documentsNaming(spec)).toEqual([abs]);

		await fs.writeFile(abs, "# Doc\n\nNo explorer now.\n");
		expect(await subject.explore(abs, "api", false)).toEqual({ kind: "no-block" });
		expect(subject.documentsNaming(spec)).toEqual([]);

		await doc('spec="./photos-v2.yaml" before={null}');
		await subject.explore(abs, "api", false);
		const { tree } = new DocumentService(builtinRegistry, assetUrl).parse("# Doc\n", abs);
		expect(await subject.checkDocument(abs, tree)).toEqual([]);
		expect(subject.documentsNaming(spec)).toEqual([]);

		await subject.explore(abs, "api", false);
		await fs.rm(abs);
		expect((await subject.explore(abs, "api", false)).kind).toBe("not-found");
		expect(subject.documentsNaming(spec)).toEqual([]);
	});

	it("forgets a file a block no longer names", async () => {
		const abs = await doc('spec="./photos-v2.yaml" before={null}');
		const subject = service();
		await subject.explore(abs, "api", false);
		await doc('spec="./photos-v1.yaml" before={null}');
		await subject.explore(abs, "api", false);
		expect(subject.documentsNaming(path.join(root, "photos-v2.yaml"))).toEqual([]);
	});
});

describe("before specs in git", () => {
	beforeEach(async () => {
		runGit("init", "-q", "-b", "main");
		await fs.copyFile(path.join(root, "photos-v1.yaml"), path.join(root, "openapi.yaml"));
		runGit("add", "openapi.yaml", "common.yaml");
		runGit("commit", "-q", "-m", "v1");
	});

	it("compares an uncommitted change with the spec at HEAD by default (S5)", async () => {
		await fs.copyFile(path.join(root, "photos-v2.yaml"), path.join(root, "openapi.yaml"));
		const abs = await doc('spec="./openapi.yaml"');
		const result = ok(await service().explore(abs, "api", false));
		expect(result.beforeLabel).toBe("openapi.yaml@HEAD");
		expect(result.before?.version).toBe("1.4.0");
		expect(result.differences?.length).toBeGreaterThan(0);
		// The before spec's $ref to common.yaml is read at the same commit.
		expect(result.before?.shapes.Error).toBeDefined();
	});

	it("draws the explorer plain once the change is committed (S6)", async () => {
		const abs = await doc('spec="./openapi.yaml"');
		expect(ok(await service().explore(abs, "api", false))).toMatchObject({
			before: null,
			beforeLabel: null,
		});
	});

	it("reads a before spec at a ref (S13), and sees a moved ref on the next load", async () => {
		await fs.copyFile(path.join(root, "photos-v2.yaml"), path.join(root, "openapi.yaml"));
		runGit("commit", "-q", "-am", "v2");
		const abs = await doc('spec="./openapi.yaml" before="./openapi.yaml@HEAD~1"');
		const subject = service();
		const result = ok(await subject.explore(abs, "api", false));
		expect(result.before?.version).toBe("1.4.0");
		expect(result.beforeLabel).toBe("./openapi.yaml@HEAD~1");

		const atMain = await doc('spec="./openapi.yaml" before="./openapi.yaml@main"');
		expect(ok(await subject.explore(atMain, "api", false)).differences).toEqual([]);
		await fs.copyFile(path.join(root, "photos-v1.yaml"), path.join(root, "openapi.yaml"));
		runGit("commit", "-q", "-am", "back to v1");
		await fs.copyFile(path.join(root, "photos-v2.yaml"), path.join(root, "openapi.yaml"));
		expect(ok(await subject.explore(atMain, "api", false)).before?.version).toBe("1.4.0");
	});

	it("reads a file whose name holds an @ as a file (S4)", async () => {
		await fs.copyFile(path.join(root, "photos-v1.yaml"), path.join(root, "old@v1.yaml"));
		const abs = await doc('spec="./photos-v2.yaml" before="./old@v1.yaml"');
		expect(ok(await service().explore(abs, "api", false)).before?.version).toBe("1.4.0");
	});

	it("warns, and draws no before spec, for a ref or path git does not have (S15)", async () => {
		const subject = service();
		const cases = [
			{ before: "./openapi.yaml@nope", says: 'there is no commit or ref "nope"' },
			{ before: "./photos-v1.yaml@main", says: "there is no such file" },
			{ before: "./openapi.yaml@--output=x", says: "there is no commit or ref" },
		];
		for (const { before, says } of cases) {
			const abs = await doc(`spec="./photos-v2.yaml" before="${before}"`);
			expect(ok(await subject.explore(abs, "api", false)).before).toBeNull();
			const [warning, ...rest] = await diagnostics(subject, abs);
			expect(rest).toEqual([]);
			expect(warning).toMatchObject({
				severity: "warning",
				code: "api-before-unavailable",
				prop: "before",
				blockId: "api",
			});
			expect(warning.message).toContain(says);
		}
	});

	it("raises nothing when the default before spec cannot be read (S16)", async () => {
		const abs = await doc('spec="./photos-v2.yaml"');
		const subject = service();
		expect(ok(await subject.explore(abs, "api", false)).before).toBeNull();
		expect(await diagnostics(subject, abs)).toEqual([]);
	});

	it("refuses a path at a ref outside the document's root", async () => {
		await fs.mkdir(path.join(root, "docs"));
		await fs.copyFile(path.join(root, "photos-v2.yaml"), path.join(root, "docs/spec.yaml"));
		const roots = new RootsService(root, os.homedir(), [path.join(root, "docs")]);
		const subject = new ApiSpecsService(
			roots,
			new DocsService(roots, builtinRegistry),
			builtinRegistry,
		);
		const abs = path.join(root, "docs/doc.md");
		await fs.writeFile(
			abs,
			'<ApiExplorer id="api" interfaceType="http" spec="./spec.yaml" before="../openapi.yaml@HEAD" />\n',
		);
		expect(ok(await subject.explore(abs, "api", false)).before).toBeNull();
		const [warning] = await diagnostics(subject, abs);
		expect(warning.message).toContain("outside the document's root");
	});
});

describe("before specs without git", () => {
	it("warns that the root is not in a repository", async () => {
		const abs = await doc('spec="./photos-v2.yaml" before="./photos-v1.yaml@main"');
		const [warning] = await diagnostics(service(), abs);
		expect(warning).toMatchObject({ code: "api-before-unavailable" });
		expect(warning.message).toContain("not in a git repository");
	});

	it("warns that git is not installed", async () => {
		const missingGit: GitRunner = () =>
			Promise.reject(Object.assign(new Error("spawn git ENOENT"), { code: "ENOENT" }));
		const abs = await doc('spec="./photos-v2.yaml" before="./photos-v1.yaml@main"');
		const subject = service(missingGit);
		expect(ok(await subject.explore(abs, "api", false)).before).toBeNull();
		const [warning] = await diagnostics(subject, abs);
		expect(warning.message).toContain("git is not installed");
	});
});

describe("ApiSpecsService.checkDocument", () => {
	it("reports each spec problem with its code and level", async () => {
		await fs.writeFile(path.join(root, "bad.yaml"), "a: [\n");
		await fs.writeFile(path.join(root, "swagger.json"), '{"swagger":"2.0"}');
		await fs.writeFile(path.join(root, "huge.yaml"), `#${"x".repeat(5 * 1024 * 1024)}\n`);
		const cases = [
			{ attributes: 'spec="./nope.yaml"', code: "api-spec-missing", severity: "error" },
			{ attributes: 'spec="./bad.yaml"', code: "api-spec-unparseable", severity: "error" },
			{ attributes: 'spec="./swagger.json"', code: "api-spec-unsupported", severity: "error" },
			{ attributes: 'spec="./huge.yaml"', code: "api-spec-too-large", severity: "error" },
			{
				attributes: 'spec="./photos-v1.yaml" before="./huge.yaml"',
				code: "api-spec-too-large",
				severity: "error",
			},
			{
				attributes: 'spec="./photos-v1.yaml" before="./bad.yaml"',
				code: "api-before-unavailable",
				severity: "warning",
			},
		];
		const subject = service();
		for (const { attributes, code, severity } of cases) {
			const abs = await doc(attributes);
			expect(await diagnostics(subject, abs)).toEqual([
				expect.objectContaining({ code, severity, blockId: "api" }),
			]);
		}
	});

	it("names the file as the author wrote it (U6)", async () => {
		const abs = await doc('spec="./nope.yaml"');
		const [diagnostic] = await diagnostics(service(), abs);
		expect(diagnostic.message).toContain('"./nope.yaml"');
	});

	it("raises nothing for a spec and before spec that read", async () => {
		const abs = await doc('spec="./photos-v2.yaml" before="./photos-v1.yaml"');
		expect(await diagnostics(service(), abs)).toEqual([]);
	});
});
