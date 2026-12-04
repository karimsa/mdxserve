import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import config from "../app.config";
import lockup from "../src/opening/lockup.json";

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

	it("has the tile's colour behind the adaptive icon", () => {
		expect(config.android?.adaptiveIcon?.backgroundColor).toBe(tileColor);
	});

	it("draws the mark on a transparent canvas for the adaptive icon", async () => {
		const mark = await inspect("assets/mark.png");
		expect([mark.width, mark.height, mark.channels]).toEqual([1024, 1024, 4]);
		expect(mark.corner[3]).toBe(0);
	});
});

/** A PNG's pixels, decoded with an alpha channel. */
async function pixels(file: string) {
	return sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
}

/** The colour at a point of a launch image, given in points of the lockup's box. */
async function colorAt(theme: "light" | "dark", x: number, y: number) {
	const { data, info } = await pixels(path.join(mobileRoot, `assets/opening-${theme}.png`));
	const scale = info.width / lockup.box;
	const offset = (Math.round(y * scale) * info.width + Math.round(x * scale)) * 4;
	return Array.from(data.subarray(offset, offset + 4));
}

describe("the launch screen", () => {
	let generated: string;
	beforeAll(() => {
		generated = mkdtempSync(path.join(tmpdir(), "mdxserve-icon-"));
		execFileSync(process.execPath, [
			path.join(mobileRoot, "scripts/render-icon.mjs"),
			"--out",
			generated,
		]);
	});
	afterAll(() => rmSync(generated, { recursive: true, force: true }));

	it("is what `yarn mobile icon` renders from the logo and the bundled Manrope", async () => {
		expect(readFileSync(path.join(generated, "src/opening/lockup.json"), "utf8")).toBe(
			readFileSync(path.join(mobileRoot, "src/opening/lockup.json"), "utf8"),
		);
		// Pixels rather than bytes, so another platform's PNG encoder cannot fail it; on one
		// machine the files are the same byte for byte.
		for (const file of [
			"assets/icon.png",
			"assets/mark.png",
			"assets/opening-light.png",
			"assets/opening-dark.png",
			"assets/opening-mark.png",
			...[
				...["library", "search", "servers", "settings"].map((tab) => `assets/tabs/${tab}`),
				...readdirSync(path.join(mobileRoot, "assets/toolbar"))
					.filter((name) => !name.includes("@"))
					.map((name) => `assets/toolbar/${name.replace(/\.png$/, "")}`),
			].flatMap((base) => [`${base}.png`, `${base}@2x.png`, `${base}@3x.png`]),
		]) {
			const committed = await pixels(path.join(mobileRoot, file));
			const fresh = await pixels(path.join(generated, file));
			expect(fresh.info).toEqual(committed.info);
			let largest = 0;
			for (let index = 0; index < fresh.data.length; index++) {
				largest = Math.max(largest, Math.abs(fresh.data[index] - committed.data[index]));
			}
			expect(largest).toBeLessThanOrEqual(2);
		}
	});

	it("is a square at three times the splash image's width, for the 1x, 2x and 3x images", async () => {
		const splash = config.plugins?.find(
			(plugin) => Array.isArray(plugin) && plugin[0] === "expo-splash-screen",
		) as [string, { imageWidth: number }];
		expect(splash[1].imageWidth).toBe(lockup.box);
		for (const theme of ["light", "dark"]) {
			const { info } = await pixels(path.join(mobileRoot, `assets/opening-${theme}.png`));
			expect([info.width, info.height]).toEqual([lockup.box * 3, lockup.box * 3]);
		}
	});

	it("gives Android, whose launch screen is a circle, the tile alone in the lockup's square", async () => {
		const splash = config.plugins?.find(
			(plugin) => Array.isArray(plugin) && plugin[0] === "expo-splash-screen",
		) as [string, { android: { image: string; dark: { image: string } } }];
		expect(splash[1].android).toEqual({
			image: "./assets/opening-mark.png",
			dark: { image: "./assets/opening-mark.png" },
		});
		const { data, info } = await pixels(path.join(mobileRoot, "assets/opening-mark.png"));
		expect([info.width, info.height]).toEqual([lockup.box * 4, lockup.box * 4]);
		const scale = info.width / lockup.box;
		const at = (x: number, y: number) => {
			const offset = (Math.round(y * scale) * info.width + Math.round(x * scale)) * 4;
			return Array.from(data.subarray(offset, offset + 4));
		};
		const unit = lockup.tile.size / lockup.mark.grid;
		expect(at(lockup.tile.x + 8 * unit, lockup.tile.y + 8 * unit)).toEqual([
			...hex(lockup.mark.tile.color),
			255,
		]);
		// No wordmark: the band below the tile is empty.
		for (let x = 0; x < lockup.box; x += 4) {
			expect(at(x, lockup.tile.y + lockup.tile.size + 30)[3]).toBe(0);
		}
	});

	it("puts the page colour of each theme behind the lockup", () => {
		const splash = config.plugins?.find(
			(plugin) => Array.isArray(plugin) && plugin[0] === "expo-splash-screen",
		) as [string, { backgroundColor: string; dark: { backgroundColor: string; image: string } }];
		expect(splash[1].backgroundColor).toBe(lockup.themes.light.page);
		expect(splash[1].dark).toEqual({
			image: "./assets/opening-dark.png",
			backgroundColor: lockup.themes.dark.page,
		});
	});

	it.each(["light", "dark"] as const)(
		"draws the tile, the arrow and the wordmark in the %s theme's colours on transparency",
		async (theme) => {
			expect(await colorAt(theme, 1, 1)).toEqual([0, 0, 0, 0]);
			const unit = lockup.tile.size / lockup.mark.grid;
			// A corner of the tile inside its rounding, the middle of the arrow's bar.
			expect(await colorAt(theme, lockup.tile.x + 8 * unit, lockup.tile.y + 8 * unit)).toEqual([
				...hex(lockup.mark.tile.color),
				255,
			]);
			expect(await colorAt(theme, lockup.tile.x + 16 * unit, lockup.tile.y + 40 * unit)).toEqual([
				...hex(lockup.mark.arrow.color),
				255,
			]);
			// Some of the wordmark is drawn in each of its two colours.
			const { data } = await pixels(path.join(mobileRoot, `assets/opening-${theme}.png`));
			const colors = new Set<string>();
			for (let index = 0; index < data.length; index += 4) {
				if (data[index + 3] === 255) colors.add(hexOf(data.subarray(index, index + 3)));
			}
			expect(colors).toContain(lockup.themes[theme].mdx);
			expect(colors).toContain(lockup.themes[theme].serve);
		},
	);
});

function hexOf(rgb: Uint8Array) {
	return `#${Array.from(rgb, (value) => value.toString(16).padStart(2, "0")).join("")}`;
}
