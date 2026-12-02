import { it, expect } from "vitest";
import { assert, property, string, integer } from "fast-check";
import { convertDiagramInput } from "../../src/diagrams/controller.js";
import { input } from "./fixture.js";

// The wire names the dialog `session`.
const wireInput = { session: input.dialog, revision: input.revision, text: input.text };
it("rejects invalid revisions and never accepts oversized text", () => {
	assert(
		property(integer({ max: 0 }), string(), (revision, text) => {
			expect(convertDiagramInput.safeParse({ ...wireInput, revision, text }).success).toBe(false);
		}),
	);
	expect(convertDiagramInput.safeParse({ ...wireInput, text: "x".repeat(16001) }).success).toBe(
		false,
	);
});
