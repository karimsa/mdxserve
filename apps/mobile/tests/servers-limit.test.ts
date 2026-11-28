import { describe, expect, it } from "@jest/globals";
import { array, assert, asyncProperty, integer, nat } from "fast-check";
import { limitConcurrency } from "../src/discovery/limit";
import type { ProbeResult } from "../src/servers/connection";

describe("limitConcurrency", () => {
	it("never runs more than the limit at once, and runs every call", async () => {
		await assert(
			asyncProperty(
				integer({ min: 1, max: 6 }),
				array(nat(5), { maxLength: 30 }),
				async (limit, delays) => {
					let running = 0;
					let most = 0;
					const limited = limitConcurrency(async (origin): Promise<ProbeResult> => {
						running += 1;
						most = Math.max(most, running);
						await new Promise((resolve) => setTimeout(resolve, Number(origin)));
						running -= 1;
						return { kind: "failed", cause: origin };
					}, limit);
					const results = await Promise.all(delays.map((delay) => limited(String(delay))));
					expect(most).toBeLessThanOrEqual(limit);
					expect(results.map((result) => (result.kind === "failed" ? result.cause : ""))).toEqual(
						delays.map(String),
					);
				},
			),
			{ numRuns: 40 },
		);
	});
});
