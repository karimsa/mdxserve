import { expect, it } from "vitest";
import { array, assert, integer, property, record } from "fast-check";
import { RateLimit } from "../../src/auth/rate-limit.js";
import { MAX_TRACKED_ADDRESSES } from "../../src/auth/policy.js";

const takes = array(
	record({ address: integer({ min: 0, max: 3 }), step: integer({ min: 0, max: 30 }) }),
	{ maxLength: 200 },
);

it("never accepts more than the limit per address in any window", () => {
	assert(
		property(takes, (sequence) => {
			const limit = new RateLimit(5, 60);
			const accepted = new Map<number, number[]>();
			let now = 1000;
			for (const { address, step } of sequence) {
				now += step;
				if (!limit.take(String(address), now)) continue;
				accepted.set(address, [...(accepted.get(address) ?? []), now]);
			}
			for (const times of accepted.values()) {
				for (const start of times) {
					const inWindow = times.filter((time) => time >= start && time < start + 60);
					expect(inWindow.length).toBeLessThanOrEqual(5);
				}
			}
		}),
	);
});

it("never remembers more addresses than the maximum", () => {
	assert(
		property(array(integer({ min: 0, max: 5000 }), { maxLength: 3000 }), (addresses) => {
			const limit = new RateLimit(5, 60);
			for (const address of addresses) {
				limit.take(String(address), 1000);
				expect(limit.size()).toBeLessThanOrEqual(MAX_TRACKED_ADDRESSES);
			}
		}),
		{ numRuns: 5 },
	);
});
