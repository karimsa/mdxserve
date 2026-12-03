const assert = require("node:assert/strict");
const { test } = require("node:test");
const { shouldMoveNext } = require("../../.github/scripts/next-dist-tag.cjs");

test("moves next to a stable release that is newer than it", () => {
	assert.equal(shouldMoveNext("0.9.0", "0.6.0-rc.5"), true);
	assert.equal(shouldMoveNext("0.9.1", "0.9.0"), true);
	assert.equal(shouldMoveNext("1.0.0", "0.12.3-rc.2"), true);
});

test("moves next from a release's own candidate to the release", () => {
	assert.equal(shouldMoveNext("0.9.0", "0.9.0-rc.3"), true);
	assert.equal(shouldMoveNext("0.9.0", "0.9.0"), true);
});

test("moves next when the package has none", () => {
	assert.equal(shouldMoveNext("0.9.0", ""), true);
});

test("leaves next on a candidate of a later version", () => {
	assert.equal(shouldMoveNext("0.9.1", "0.10.0-rc.1"), false);
	assert.equal(shouldMoveNext("0.9.1", "1.0.0-rc.1"), false);
	assert.equal(shouldMoveNext("0.9.1", "0.9.2-rc.1"), false);
});

test("compares numbers, not text", () => {
	assert.equal(shouldMoveNext("0.10.0", "0.9.5-rc.1"), true);
});

test("refuses a prerelease or anything that is not a version", () => {
	assert.throws(() => shouldMoveNext("0.9.0-rc.1", "0.8.0"));
	assert.throws(() => shouldMoveNext("latest", "0.8.0"));
	assert.throws(() => shouldMoveNext("0.9.0", "not-a-version"));
});
