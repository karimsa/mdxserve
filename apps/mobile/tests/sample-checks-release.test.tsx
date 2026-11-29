// First, before the app's modules read it.
import { VARIANT } from "./setup/release-variant";
import { describe, expect, it } from "@jest/globals";
import { SAMPLE_ORIGIN } from "../src/sample-server/identity";
import { apiClientFor } from "../src/servers/transport";

// A release build's sample server: Metro folds the variant, so checks.json is never required.
describe(`the sample server in a ${VARIANT} build`, () => {
	it("has no Developer checks root (U23)", async () => {
		const { roots } = await apiClientFor(SAMPLE_ORIGIN).listRoots.query();
		expect(roots).toEqual([{ name: "Examples", dir: "/sample/Examples" }]);
	});

	it("answers a developer check's path with NOT_FOUND", async () => {
		const client = apiClientFor(SAMPLE_ORIGIN);
		for (const call of [
			client.getFolderListing.query({ path: "/sample/Developer checks" }),
			client.getDocument.query({ path: "/sample/Developer checks/diagrams.md" }),
		]) {
			const error = (await call.catch((caught: unknown) => caught)) as { data?: { code?: string } };
			expect(error.data?.code).toBe("NOT_FOUND");
		}
		const { results } = await client.searchDocs.query({ query: "purpose" });
		expect(results.map((result) => result.path)).toEqual([]);
	});
});
