import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { frameGeometry } from "../src/frame-geometry";
import { bezelGeometry, shotById, SHOTS } from "../src/shots";

const bezelsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../bezels");

describe("the store shots", () => {
	it("lays the iPhone frame out as the approved 1206×2622 canvas does, scaled to 6.9 inches", () => {
		const scale = 1320 / 1206;
		const approved = {
			phone: { x: 78, y: 640, width: 1049, height: 2229, padding: 22, radius: 150 },
			screen: { x: 100, y: 662, width: 1005, height: 2185, radius: 128 },
			headline: { size: 92, tracking: -2.5 },
		};
		const geometry = frameGeometry(shotById("reader"));
		for (const part of ["phone", "screen", "headline"] as const)
			for (const [name, length] of Object.entries(approved[part]))
				expect(
					Math.abs(geometry[part][name as keyof (typeof geometry)[typeof part]] - length * scale),
				).toBeLessThan(1.5);
	});

	it("keeps each capture's aspect ratio and runs the phone off the bottom edge", () => {
		for (const shot of SHOTS) {
			const { phone, screen } = frameGeometry(shot);
			const { width, height } = shot.device.screen;
			expect(screen.width / screen.height).toBeCloseTo(width / height, 6);
			expect(phone.x).toBeGreaterThanOrEqual(0);
			expect(phone.x + phone.width).toBeLessThanOrEqual(shot.canvas.width);
			expect(phone.y + phone.height).toBeGreaterThan(shot.canvas.height);
		}
	});

	it("exports the iPad shots at the size deliver files under the 13-inch iPad set", () => {
		// fastlane deliver 2.242.0 (apps/app-store/Gemfile.lock) takes 2064×2752 as
		// APP_IPAD_PRO_3GEN_129, the 13-inch iPad display type, and no other.
		const ipad = SHOTS.filter((shot) => shot.id.startsWith("ipad-"));
		expect(ipad.map((shot) => [shot.id, shot.copy])).toEqual([
			["ipad-reader", "reader"],
			["ipad-comments", "comments"],
			["ipad-diagram", "diagram"],
			["ipad-data", "data"],
		]);
		for (const shot of ipad) {
			expect(shot.canvas).toEqual({ width: 2064, height: 2752 });
			// The capture is the iPad Pro 13-inch (M5) screen, in portrait.
			expect(shot.device.screen).toEqual({ width: 2064, height: 2752 });
		}
	});

	it("has one shot per id", () => {
		expect(new Set(SHOTS.map((shot) => shot.id)).size).toBe(SHOTS.length);
	});

	it("fills each bezel's opening with its capture at the capture's own aspect ratio", () => {
		const bezelled = SHOTS.filter((shot) => shot.device.bezel);
		expect(bezelled.map((shot) => shot.id)).toEqual([
			"duo-reader",
			"duo-comments",
			"duo-outer",
			"duo-data",
			"duo-inner",
			"ipad-reader",
			"ipad-comments",
			"ipad-diagram",
			"ipad-data",
		]);
		for (const shot of bezelled) {
			const geometry = bezelGeometry(shot);
			if (!geometry) throw new Error(`${shot.id} has no bezel geometry`);
			const { width, height } = shot.device.screen;
			expect(geometry.screen.width / geometry.screen.height).toBeCloseTo(width / height, 6);
			expect(geometry.bezel.x).toBeGreaterThanOrEqual(0);
			expect(geometry.bezel.x + geometry.bezel.width).toBeLessThanOrEqual(shot.canvas.width);
			expect(geometry.bezel.y + geometry.bezel.height).toBeGreaterThan(shot.canvas.height);
		}
		expect(bezelGeometry(shotById("reader"))).toBeUndefined();
	});

	// The bezels are never committed (their licence forbids it), so this runs only where they are.
	const bezels = new Map(
		SHOTS.flatMap((shot) =>
			shot.device.bezel ? [[shot.device.bezel.file, shot.device.bezel]] : [],
		),
	);
	for (const bezel of bezels.values()) {
		const file = path.join(bezelsDir, bezel.file);
		it.skipIf(!fs.existsSync(file))(`measured ${bezel.file}'s opening from its alpha`, async () => {
			const { data, info } = await sharp(file)
				.ensureAlpha()
				.raw()
				.toBuffer({ resolveWithObject: true });
			expect({ width: info.width, height: info.height }).toEqual(bezel.size);
			const alpha = (column: number, row: number) =>
				data[(row * info.width + column) * info.channels + 3];
			const { x, y, width, height } = bezel.opening;
			const middleX = x + Math.floor(width / 2);
			const middleY = y + Math.floor(height / 2);
			// Each straight edge's first pixel inside the opening is clear (alpha below 128, as it was
			// measured), the one outside it is not.
			for (const inside of [
				alpha(x, middleY),
				alpha(x + width - 1, middleY),
				alpha(middleX, y),
				alpha(middleX, y + height - 1),
			])
				expect(inside).toBeLessThan(128);
			for (const outside of [
				alpha(x - 1, middleY),
				alpha(x + width, middleY),
				alpha(middleX, y - 1),
				alpha(middleX, y + height),
			])
				expect(outside).toBeGreaterThanOrEqual(128);
		});
	}
});
