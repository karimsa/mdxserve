import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const repositoryRoot = resolve(import.meta.dirname, "../..");
const read = (file: string) => readFileSync(resolve(repositoryRoot, file), "utf8");

describe("the favicon", () => {
	it("is the same on the site as in the web client, which the server serves", () => {
		expect(read("apps/site/public/favicon.svg")).toBe(read("apps/web/src/public/favicon.svg"));
	});
});
