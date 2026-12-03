import { describe, expect, it } from "vitest";
import {
	OPEN_REQUEST_EVENT,
	SERVER_EVENTS,
	openRequestAckSchema,
	openRequestSchema,
	openRequestsHandshakeSchema,
} from "../live-update.js";

describe("the open request protocol", () => {
	it("keeps the open request out of the no-payload signals", () => {
		expect(Object.values(SERVER_EVENTS)).not.toContain(OPEN_REQUEST_EVENT);
	});

	it("declares open requests only with openRequests: true, beside a token", () => {
		expect(openRequestsHandshakeSchema.safeParse({ openRequests: true }).success).toBe(true);
		expect(
			openRequestsHandshakeSchema.safeParse({ openRequests: true, token: "abc" }).success,
		).toBe(true);
		for (const auth of [
			{},
			{ token: "abc" },
			{ openRequests: "true" },
			{ openRequests: false },
			null,
		])
			expect(openRequestsHandshakeSchema.safeParse(auth).success).toBe(false);
	});

	it("takes a path and answers opened or asked", () => {
		expect(openRequestSchema.safeParse({ path: "/r/plan.md" }).success).toBe(true);
		expect(openRequestSchema.safeParse({ path: "" }).success).toBe(false);
		expect(openRequestSchema.safeParse({ path: "x".repeat(4097) }).success).toBe(false);
		expect(openRequestAckSchema.safeParse({ result: "opened" }).success).toBe(true);
		expect(openRequestAckSchema.safeParse({ result: "asked" }).success).toBe(true);
		expect(openRequestAckSchema.safeParse({ result: "no-answer" }).success).toBe(false);
	});
});
