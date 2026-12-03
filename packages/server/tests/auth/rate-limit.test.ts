import { expect, it } from "vitest";
import { RateLimit } from "../../src/auth/rate-limit.js";
import { MAX_TRACKED_ADDRESSES } from "../../src/auth/policy.js";

it("accepts the limit within the window, refuses past it, and accepts again once it passes", () => {
	const limit = new RateLimit(5, 60);
	for (let index = 0; index < 5; index += 1) expect(limit.take("a", 100 + index)).toBe(true);
	expect(limit.take("a", 110)).toBe(false);
	expect(limit.take("b", 110)).toBe(true);
	expect(limit.take("a", 160)).toBe(true);
});

it("does not count a refused take", () => {
	const limit = new RateLimit(1, 60);
	expect(limit.take("a", 0)).toBe(true);
	for (let now = 1; now < 60; now += 1) expect(limit.take("a", now)).toBe(false);
	expect(limit.take("a", 60)).toBe(true);
});

it("drops an address whose window is empty, and holds at most the tracked maximum", () => {
	const limit = new RateLimit(5, 60);
	limit.take("a", 0);
	limit.take("b", 100);
	expect(limit.size()).toBe(1);
	for (let index = 0; index < MAX_TRACKED_ADDRESSES + 10; index += 1)
		limit.take(`ip-${index}`, 200);
	expect(limit.size()).toBe(MAX_TRACKED_ADDRESSES);
});
