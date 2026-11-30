/**
 * The App Store screenshot set: one entry per image, with the size App Store Connect takes for
 * it, the capture of the app it frames and where the phone sits. `yarn app-store capture`
 * writes the captures (`captures/<shot>.png`), the stories frame them (`Shots.stories.tsx`, with
 * the copy from `listing.md`) and `yarn app-store export` renders each story at its size
 * (`screenshots/<shot>.png`, committed; a placeholder for a missing capture goes to `out/`).
 */

interface Size {
	width: number;
	height: number;
}

/** A device whose screen a capture is of, at its native pixel size. */
interface Device {
	name: string;
	screen: Size;
}

const IPHONE: Device = { name: "iPhone 17 Pro", screen: { width: 1206, height: 2622 } };
/** iPhone Duo unfolded: the inner display, held sideways. */
const DUO_INNER: Device = {
	name: "iPhone Duo, unfolded",
	screen: { width: 2853, height: 2007 },
};
/** iPhone Duo folded: the outer display. */
const DUO_OUTER: Device = {
	name: "iPhone Duo, folded",
	screen: { width: 1398, height: 2034 },
};

/**
 * Where the phone sits on the canvas. Every other length is the approved iPhone canvas's
 * (1206×2622) times `scale`: the type, the text block's top and gap, the frame's padding and
 * its radii.
 */
interface FrameLayout {
	scale: number;
	phone: { x: number; y: number; width: number };
}

export interface Shot {
	/** The story's export name, the capture's and the exported image's base name. */
	id: ShotId;
	/** The image App Store Connect takes, in pixels. */
	canvas: Size;
	device: Device;
	layout: FrameLayout;
}

export type ShotId = "reader" | "comments" | "diagram" | "data" | "duo-inner" | "duo-outer";

/**
 * App Store Connect's iPhone page shows the 6.9" set and scales it down for smaller iPhones, so
 * the captures (6.3", 1206×2622) are framed on a 6.9" canvas: the approved layout times 1320/1206.
 */
const IPHONE_SCALE = 1320 / 1206;
const IPHONE_LAYOUT: FrameLayout = {
	scale: IPHONE_SCALE,
	phone: {
		x: Math.round(78 * IPHONE_SCALE),
		y: Math.round(640 * IPHONE_SCALE),
		width: Math.round(1049 * IPHONE_SCALE),
	},
};

const iphone = (id: ShotId): Shot => ({
	id,
	canvas: { width: 1320, height: 2868 },
	device: IPHONE,
	layout: IPHONE_LAYOUT,
});

export const SHOTS: readonly Shot[] = [
	iphone("reader"),
	iphone("comments"),
	iphone("diagram"),
	iphone("data"),
	{
		id: "duo-inner",
		canvas: { width: 2853, height: 2007 },
		device: DUO_INNER,
		layout: { scale: 1.1, phone: { x: 290, y: 520, width: 2273 } },
	},
	{
		id: "duo-outer",
		canvas: { width: 1398, height: 2034 },
		device: DUO_OUTER,
		layout: { scale: 1, phone: { x: 100, y: 600, width: 1198 } },
	},
];

export function shotById(id: ShotId): Shot {
	const shot = SHOTS.find((candidate) => candidate.id === id);
	if (!shot) throw new Error(`No shot called ${id}`);
	return shot;
}

/** The approved canvas's lengths, in pixels, before `scale`. */
const BASE = {
	textTop: 170,
	textGap: 36,
	sideMargin: 78,
	headline: 92,
	headlineTracking: -2.5,
	subtitle: 46,
	padding: 22,
	phoneRadius: 150,
	screenRadius: 128,
};

interface Rect {
	x: number;
	y: number;
	width: number;
	height: number;
}

/** Every box and size a frame draws, in canvas pixels. */
export interface FrameGeometry {
	text: { top: number; gap: number; sideMargin: number };
	headline: { size: number; tracking: number };
	subtitle: { size: number };
	phone: Rect & { padding: number; radius: number };
	screen: Rect & { radius: number };
}

export function frameGeometry(shot: Shot): FrameGeometry {
	const { scale, phone } = shot.layout;
	const padding = BASE.padding * scale;
	const screenWidth = phone.width - 2 * padding;
	const screenHeight = (screenWidth * shot.device.screen.height) / shot.device.screen.width;
	return {
		text: {
			top: BASE.textTop * scale,
			gap: BASE.textGap * scale,
			sideMargin: BASE.sideMargin * scale,
		},
		headline: { size: BASE.headline * scale, tracking: BASE.headlineTracking * scale },
		subtitle: { size: BASE.subtitle * scale },
		phone: {
			x: phone.x,
			y: phone.y,
			width: phone.width,
			height: screenHeight + 2 * padding,
			padding,
			radius: BASE.phoneRadius * scale,
		},
		screen: {
			x: phone.x + padding,
			y: phone.y + padding,
			width: screenWidth,
			height: screenHeight,
			radius: BASE.screenRadius * scale,
		},
	};
}
