import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { deliverMetadata, parseListing } from "../src/listing";
import { screenshotCopy } from "../src/listing-parser";
import { SHOTS } from "../src/shots";

const listingFile = path.join(path.dirname(fileURLToPath(import.meta.url)), "../listing.md");
const listing = parseListing(fs.readFileSync(listingFile, "utf8"));

/** Length as App Store Connect counts characters: in code points, not UTF-16 units. */
const characters = (text: string) => [...text].length;
const bytes = (text: string) => Buffer.byteLength(text, "utf8");

describe("the App Store listing", () => {
	it("keeps within App Store Connect's limits", () => {
		expect(characters(listing.name)).toBeLessThanOrEqual(30);
		expect(characters(listing.subtitle)).toBeLessThanOrEqual(30);
		expect(characters(listing.promotionalText ?? "")).toBeLessThanOrEqual(170);
		expect(characters(listing.description)).toBeLessThanOrEqual(4000);
		expect(bytes(listing.reviewNotes)).toBeLessThanOrEqual(4000);
	});

	it("lists keywords in at most 100 bytes, with no space after a comma", () => {
		expect(bytes(listing.keywords)).toBeLessThanOrEqual(100);
		expect(listing.keywords).not.toMatch(/,\s/);
		expect(listing.keywords).not.toMatch(/\n/);
	});

	it("has copy for every shot, short enough for its frame", () => {
		for (const shot of SHOTS) {
			const { headline, subtitle } = screenshotCopy(listing, shot.copy);
			expect(characters(headline), `${shot.id}'s headline`).toBeLessThanOrEqual(34);
			expect(characters(subtitle), `${shot.id}'s subtitle`).toBeLessThanOrEqual(70);
		}
	});

	it("has no copy that no shot shows", () => {
		const ids = new Set<string>(SHOTS.map((shot) => shot.copy));
		for (const copy of listing.screenshots) expect(ids).toContain(copy.shot);
		expect(new Set(listing.screenshots.map((copy) => copy.shot)).size).toBe(
			listing.screenshots.length,
		);
	});

	it("names real URLs and fastlane's category ids", () => {
		for (const url of Object.values(listing.urls)) expect(url).toMatch(/^https:\/\/\S+$/);
		for (const category of Object.values(listing.categories)) expect(category).toMatch(/^[A-Z_]+$/);
		expect(listing.reviewContact.email).toMatch(/^\S+@\S+\.\S+$/);
	});

	it("writes each field to its file in deliver's layout", () => {
		const files = deliverMetadata(listing, "+1 555 555 0100");
		expect(files.get("en-US/name.txt")).toBe(`${listing.name}\n`);
		expect(files.get("en-US/description.txt")).toBe(`${listing.description}\n`);
		expect(files.get("review_information/phone_number.txt")).toBe("+1 555 555 0100\n");
		expect(files.get("review_information/notes.txt")).toBe(`${listing.reviewNotes}\n`);
	});

	it("writes the promotional text only when the listing has one", () => {
		const without = deliverMetadata({ ...listing, promotionalText: undefined }, "+1 555 555 0100");
		expect(without.has("en-US/promotional_text.txt")).toBe(false);
		const withText = deliverMetadata(
			{ ...listing, promotionalText: "Now on iPad." },
			"+1 555 555 0100",
		);
		expect(withText.get("en-US/promotional_text.txt")).toBe("Now on iPad.\n");
	});
});

describe("parseListing", () => {
	it("keeps a section's text as written, without the blank lines around it", () => {
		const description = "FIRST POINT\n- a point\n- another\n\nLast line";
		const source = fs
			.readFileSync(listingFile, "utf8")
			.replace(/## Description\n[\s\S]*?\n## /, `## Description\n\n\n${description}\n\n## `);
		expect(parseListing(source).description).toBe(description);
	});

	it("names a missing label", () => {
		const source = fs.readFileSync(listingFile, "utf8").replace(/^- Support: .*$/m, "");
		expect(() => parseListing(source)).toThrow(/- Support:/);
	});
});
