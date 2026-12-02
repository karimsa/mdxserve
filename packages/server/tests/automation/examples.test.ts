import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getPackageRoot } from "../../src/infra/pkg.js";
import { validateSource } from "../../src/validation/validate.js";
import { builtinRegistry as registry } from "../helpers/components.js";
import { createMetadataPort } from "../helpers/metadata.js";
import { documentResultSchema } from "../../src/docs/controller.js";
import { DocsService } from "../../src/docs/service.js";
import { RootsService } from "../../src/roots/service.js";

// The real builtin prop schemas (tests/helpers/components.ts), so this test needs no build step.
const exampleDir = path.join(getPackageRoot(), "../../example");
const examples = fs
	.readdirSync(exampleDir, { recursive: true, encoding: "utf8" })
	.filter((file) => /\.mdx?$/.test(file))
	.sort();

describe("example/", () => {
	it("has documents to check", () => {
		expect(examples.length).toBeGreaterThan(0);
	});

	it.each(examples)("%s passes validation with no diagnostics", async (file) => {
		const abs = path.join(exampleDir, file);
		const result = await validateSource({
			metadata: createMetadataPort(),
			source: fs.readFileSync(abs, "utf8"),
			path: abs,
			registry,
		});
		expect(result.diagnostics).toEqual([]);
		expect(result.ok).toBe(true);
	});

	it.each(examples)("%s reads as a schema-valid document tree", async (file) => {
		// An absolute path resolves with no mounted roots.
		const docs = new DocsService(new RootsService(exampleDir, exampleDir, []), registry);
		const result = await docs.readDocument(path.join(exampleDir, file));
		expect(result.kind).toBe("ok");
		if (result.kind !== "ok") return;
		const output = { document: result.document, version: result.version };
		expect(documentResultSchema.parse(output)).toEqual(output);
	});
});
