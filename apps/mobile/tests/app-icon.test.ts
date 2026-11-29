import { describe, expect, it } from "@jest/globals";
import { readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import config from "../app.config";

const mobileRoot = path.join(__dirname, "..");
const logo = readFileSync(path.join(mobileRoot, "../web/src/public/favicon.svg"), "utf8");
const tileColor = /<rect\b[^>]*fill="(#[0-9a-f]{6})"/.exec(logo)?.[1];

/** A PNG's size, channel count and the colour of its top left pixel. */
async function inspect(file: string) {
	const image = sharp(path.join(mobileRoot, file));
	const { width, height, channels } = await image.metadata();
	const { data } = await image.raw().toBuffer({ resolveWithObject: true });
	const corner = Array.from(data.subarray(0, channels));
	return { width, height, channels, corner };
}

function hex(color: string) {
	return [1, 3, 5].map((offset) => Number.parseInt(color.slice(offset, offset + 2), 16));
}

// `yarn mobile icon` (scripts/render-icon.mjs) renders these from the logo.
describe("the app icon", () => {
	it("is a 1024 px square with no alpha channel, as iOS requires", async () => {
		const icon = await inspect("assets/icon.png");
		expect([icon.width, icon.height, icon.channels]).toEqual([1024, 1024, 3]);
	});

	it("fills the canvas with the logo's tile, leaving the rounding to iOS", async () => {
		expect(tileColor).toBeDefined();
		const icon = await inspect("assets/icon.png");
		expect(icon.corner).toEqual(hex(tileColor ?? ""));
	});

	it("has the tile's colour behind the adaptive icon and the splash screen", () => {
		expect(config.android?.adaptiveIcon?.backgroundColor).toBe(tileColor);
	});

	it("draws the mark on a transparent canvas for the adaptive icon and the splash screen", async () => {
		const mark = await inspect("assets/mark.png");
		expect([mark.width, mark.height, mark.channels]).toEqual([1024, 1024, 4]);
		expect(mark.corner[3]).toBe(0);
	});
});
