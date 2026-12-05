import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { ASSETS, SHOTS } from "../src/shots";

const screenshotsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "../screenshots");

/** The committed image of `id`: what goes to Google Play. */
const imageOf = (id: string) => path.join(screenshotsDir, `${id}.png`);

describe("the committed Google Play images", () => {
	for (const shot of SHOTS) {
		it(`${shot.id}.png is its canvas's size with no alpha channel`, async () => {
			const meta = await sharp(imageOf(shot.id)).metadata();
			expect({ width: meta.width, height: meta.height }).toEqual(shot.canvas);
			expect(meta.hasAlpha).toBe(false);
		});
	}

	it("feature-graphic.png is 1024×500 with no alpha channel", async () => {
		const meta = await sharp(imageOf("feature-graphic")).metadata();
		expect({ width: meta.width, height: meta.height }).toEqual(
			ASSETS.find((asset) => asset.id === "feature-graphic")?.canvas,
		);
		expect(meta.hasAlpha).toBe(false);
	});

	it("icon.png is 512×512 and at most 1024 KB", async () => {
		const meta = await sharp(imageOf("icon")).metadata();
		expect({ width: meta.width, height: meta.height }).toEqual({ width: 512, height: 512 });
		expect(fs.statSync(imageOf("icon")).size).toBeLessThanOrEqual(1024 * 1024);
	});
});
