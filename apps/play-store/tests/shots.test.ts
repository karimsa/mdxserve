import { frameGeometry } from "@mdxserve/app-store/frame-geometry";
import { describe, expect, it } from "vitest";
import { ASSETS, SHOT_IDS, SHOTS } from "../src/shots";

describe("the Google Play shots", () => {
	it("has one shot per id, in order", () => {
		expect(SHOTS.map((shot) => shot.id)).toEqual([...SHOT_IDS]);
		expect(new Set(SHOT_IDS).size).toBe(SHOT_IDS.length);
	});

	it("keeps each canvas inside Google's limits for a promoted phone screenshot", () => {
		for (const { canvas } of SHOTS) {
			for (const side of [canvas.width, canvas.height]) {
				expect(side).toBeGreaterThanOrEqual(320);
				expect(side).toBeLessThanOrEqual(3840);
			}
			const long = Math.max(canvas.width, canvas.height);
			const short = Math.min(canvas.width, canvas.height);
			expect(long / short).toBeLessThanOrEqual(2.3);
			// At least four screenshots must be 1080×1920 or larger to be promoted.
			expect(short).toBeGreaterThanOrEqual(1080);
			expect(long).toBeGreaterThanOrEqual(1920);
		}
		expect(SHOTS.length).toBeGreaterThanOrEqual(2);
		expect(SHOTS.length).toBeLessThanOrEqual(8);
	});

	it("frames the emulator's screen at its own aspect ratio and runs the phone off the bottom", () => {
		const emulatorScreen = { width: 1080, height: 2424 };
		for (const shot of SHOTS) {
			expect(shot.device.screen).toEqual(emulatorScreen);
			const { phone, screen, camera } = frameGeometry(shot);
			expect(screen.width / screen.height).toBeCloseTo(
				emulatorScreen.width / emulatorScreen.height,
				6,
			);
			expect(phone.x).toBeGreaterThanOrEqual(0);
			expect(phone.x + phone.width).toBeLessThanOrEqual(shot.canvas.width);
			expect(phone.y + phone.height).toBeGreaterThan(shot.canvas.height);
			// The punch-hole camera sits inside the screen, centred.
			if (!camera) throw new Error(`${shot.id} has no camera`);
			expect(camera.x + camera.width / 2).toBeCloseTo(screen.x + screen.width / 2, 6);
			expect(camera.y).toBeGreaterThan(screen.y);
		}
	});

	it("sizes the feature graphic and the icon as Google asks", () => {
		expect(ASSETS.map((asset) => [asset.id, asset.canvas.width, asset.canvas.height])).toEqual([
			["feature-graphic", 1024, 500],
			["icon", 512, 512],
		]);
	});
});
