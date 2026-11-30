import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { MCP_CLEANUPS, oxmgrHasEntry, planSetup } from "../../src/setup/plan.js";

const availableArb = fc.subarray(["claude", "codex", "other"]).map((names) => new Set(names));

describe("planSetup properties", () => {
	it("lists skills first (iff present), then available cleanups in order", () => {
		fc.assert(
			fc.property(
				fc.string({ minLength: 1 }),
				fc.boolean(),
				availableArb,
				fc.boolean(),
				(skillsRoot, hasSkills, available, interactive) => {
					const steps = planSetup({ skillsRoot, hasSkills, available, interactive });
					const expected = MCP_CLEANUPS.filter((cleanup) => available.has(cleanup.client)).map(
						(cleanup) => cleanup.client,
					);
					const commands = steps.map((step) => step.command);
					expect(commands).toEqual(hasSkills ? ["npx", ...expected] : expected);
					for (const step of steps) {
						expect(step.stdio).toBe(step.command === "npx" ? "terminal" : "captured");
						expect(step.ignoreFailure).toBe(step.command !== "npx");
					}
				},
			),
			{ numRuns: 50 },
		);
	});

	it("finds an mdxserve oxmgr entry exactly when one is listed, and never throws", () => {
		fc.assert(
			fc.property(fc.array(fc.oneof(fc.constant("mdxserve"), fc.string())), (names) => {
				const listJson = JSON.stringify(names.map((name) => ({ name, status: "stopped" })));
				expect(oxmgrHasEntry(listJson)).toBe(names.includes("mdxserve"));
			}),
			{ numRuns: 100 },
		);
		fc.assert(
			fc.property(fc.string(), (text) => {
				expect([true, false, undefined]).toContain(oxmgrHasEntry(text));
			}),
			{ numRuns: 100 },
		);
	});
});
