import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseListing } from "../src/listing";
import { SHOT_IDS } from "../src/shots";

const listingFile = path.join(path.dirname(fileURLToPath(import.meta.url)), "../listing.md");
const source = fs.readFileSync(listingFile, "utf8");
const listing = parseListing(source);

/** Length as Google Play counts characters: in code points, not UTF-16 units. */
const characters = (text: string) => [...text].length;

describe("the Google Play listing", () => {
	it("keeps within Google Play's limits", () => {
		expect(characters(listing.name)).toBeLessThanOrEqual(30);
		expect(characters(listing.shortDescription)).toBeLessThanOrEqual(80);
		expect(characters(listing.fullDescription)).toBeLessThanOrEqual(4000);
	});

	it("names no Apple device or store in any value", () => {
		const values = [
			listing.name,
			listing.shortDescription,
			listing.fullDescription,
			listing.featureGraphic,
			listing.category,
			...listing.screenshots.flatMap((copy) => [copy.headline, copy.subtitle]),
		];
		for (const value of values) expect(value).not.toMatch(/\b(iPhone|iPad|iOS|App Store)\b/i);
	});

	it("has a row of copy for every shot and none for a shot that does not exist", () => {
		const rows = listing.screenshots.map((copy) => copy.shot);
		expect([...rows].sort()).toEqual([...SHOT_IDS].sort());
	});

	it("names https URLs and a valid contact email", () => {
		for (const url of Object.values(listing.urls)) expect(url).toMatch(/^https:\/\/\S+$/);
		expect(listing.email).toMatch(/^[^\s@]+@[^\s@]+\.[^\s@]+$/);
	});
});

describe("parseListing", () => {
	it("refuses a shot with no row and a row with no shot", () => {
		expect(() => parseListing(source.replace(/^\| data .*$/m, ""))).toThrow(/no row for data/);
		expect(() => parseListing(source.replace(/^\| data /m, "| extra "))).toThrow(/no row for data/);
		expect(() =>
			parseListing(source.replace(/^\| data .*$/m, (row) => `${row}\n| extra | A | B |`)),
		).toThrow(/row for extra/);
	});

	it("names a missing label", () => {
		expect(() => parseListing(source.replace(/^- Email: .*$/m, ""))).toThrow(/- Email:/);
	});
});
