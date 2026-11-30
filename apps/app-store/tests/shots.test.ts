import { describe, expect, it } from "vitest";
import { frameGeometry, shotById, SHOTS } from "../src/shots";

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

	it("has one shot per id", () => {
		expect(new Set(SHOTS.map((shot) => shot.id)).size).toBe(SHOTS.length);
	});
});
