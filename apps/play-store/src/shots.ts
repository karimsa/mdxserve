/**
 * The Google Play images: the four phone screenshots (`SHOTS`), the feature graphic and the
 * icon (`ASSETS`). `yarn play-store capture` writes each phone shot's capture
 * (`captures/<shot>.png`, from the Android emulator), the stories frame them
 * (`Shots.stories.tsx`, with the copy from `listing.md`) and `yarn play-store export` renders each
 * story at its size (`screenshots/<id>.png`, committed; a phone shot whose capture is missing goes
 * to `out/` instead).
 *
 * The phone is drawn (`@mdxserve/app-store/frame`), as an Android phone: no third party's device
 * artwork is used. The layout is the App Store set's: the same canvas, type and phone width, so
 * both stores show the same page.
 */
import type { FrameShot, Size } from "@mdxserve/app-store/frame-geometry";

/** The emulator's screen (AVD `mdxserve`, a Pixel-class phone), which a capture must match. */
const EMULATOR_SCREEN: Size = { width: 1080, height: 2424 };

/** The canvas of a phone screenshot: 1320×2868 is inside Google's 2.3 ratio (2.17) and is 1080×1920 or larger. */
const CANVAS: Size = { width: 1320, height: 2868 };

/**
 * The approved iPhone canvas (1206×2622) times 1320/1206, which the App Store set is laid out
 * on: the same type, text block and phone top.
 */
const SCALE = CANVAS.width / 1206;
const PHONE_WIDTH = Math.round(1049 * SCALE);

export interface Shot extends FrameShot {
	id: ShotId;
}

export const SHOT_IDS = ["reader", "comments", "diagram", "data"] as const;
export type ShotId = (typeof SHOT_IDS)[number];

const phoneShot = (id: ShotId): Shot => ({
	id,
	canvas: CANVAS,
	device: { name: "Android phone (emulator)", screen: EMULATOR_SCREEN },
	layout: {
		scale: SCALE,
		phone: {
			x: Math.round((CANVAS.width - PHONE_WIDTH) / 2),
			y: Math.round(640 * SCALE),
			width: PHONE_WIDTH,
		},
	},
	// A Pixel's screen: thin bezels, a centred punch-hole camera, no notch.
	drawn: {
		padding: 14,
		phoneRadius: 118,
		screenRadius: 104,
		camera: { diameter: 56, top: 40 },
	},
});

export const SHOTS: readonly Shot[] = SHOT_IDS.map(phoneShot);

export function shotById(id: ShotId): Shot {
	const shot = SHOTS.find((candidate) => candidate.id === id);
	if (!shot) throw new Error(`No shot called ${id}`);
	return shot;
}

/** The two images that are not captures of the app: Google's own sizes. */
export const ASSETS = [
	{ id: "feature-graphic", canvas: { width: 1024, height: 500 } },
	{ id: "icon", canvas: { width: 512, height: 512 } },
] as const satisfies readonly { id: string; canvas: Size }[];

export type AssetId = (typeof ASSETS)[number]["id"];
