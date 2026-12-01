/**
 * The App Store screenshot set: one entry per image, with the size App Store Connect takes for
 * it, the capture of the app it frames, where the phone sits and whose copy it shows. `yarn
 * app-store capture` writes the captures (`captures/<shot>.png`), the stories frame them
 * (`Shots.stories.tsx`, with the copy from `listing.md`) and `yarn app-store export` renders each
 * story at its size (`screenshots/<shot>.png`, committed; a placeholder for a missing capture
 * goes to `out/`).
 *
 * App Store Connect files each image in a display set by its size: the iPhone 6.9" set (reader,
 * comments, diagram, data), the iPhone Duo set, which has a folded version of each of those
 * (duo-reader, duo-comments, duo-outer for the diagram, duo-data) and then the unfolded shot
 * (duo-inner), and the iPad 13" set (ipad-reader, ipad-comments, ipad-diagram, ipad-data,
 * 2064×2752, which fastlane deliver files as APP_IPAD_PRO_3GEN_129). `SHOTS` lists them in that
 * order, which is the order each set shows.
 */

interface Size {
	width: number;
	height: number;
}

interface Rect {
	x: number;
	y: number;
	width: number;
	height: number;
}

interface Corners {
	topLeft: number;
	topRight: number;
	bottomRight: number;
	bottomLeft: number;
}

/**
 * Apple's bezel for a device (Apple Design Resources, "Bezel-iPhone-Duo" and "Bezel-iPad-Pro-(M5)"):
 * an RGBA PNG whose screen opening is transparent. Its licence forbids redistributing it, so it is never
 * committed: it sits in the gitignored `apps/app-store/bezels/` (AGENTS.md says where to get it),
 * and a frame without it draws the phone instead.
 *
 * The numbers were measured once from each PNG's alpha channel: a flood fill of the transparent
 * pixels (alpha below 128) from the bezel's centre. Both openings are exactly the device's screen
 * size, so a capture fills one at 1:1 with no scaling or cropping.
 */
interface Bezel {
	/** Its file name in `apps/app-store/bezels/`, as Apple names it. */
	file: string;
	size: Size;
	/** The transparent screen opening, in the bezel's pixels. */
	opening: Rect;
	/**
	 * The capture's corner radii, in the bezel's pixels: a little inside the opening's curves, so
	 * the bezel's opaque frame covers the capture's corners and none of the page shows through.
	 */
	radii: Corners;
}

/** A device whose screen a capture is of, at its native pixel size. */
interface Device {
	name: string;
	screen: Size;
	bezel?: Bezel;
}

const IPHONE: Device = { name: "iPhone 17 Pro", screen: { width: 1206, height: 2622 } };
/**
 * iPhone Duo unfolded: the inner display, held sideways. Its opening is rounded alike at every
 * corner (a squircle about 175 px across each corner; a circle of 120 sits inside it).
 */
const DUO_INNER: Device = {
	name: "iPhone Duo, unfolded",
	screen: { width: 2853, height: 2007 },
	bezel: {
		file: "iPhone Duo - Night Sky - Inner Open Landscape.png",
		size: { width: 3093, height: 2247 },
		opening: { x: 120, y: 120, width: 2853, height: 2007 },
		radii: { topLeft: 120, topRight: 120, bottomRight: 120, bottomLeft: 120 },
	},
};
/**
 * iPhone Duo folded: the outer display. The hinge is on the left, so the opening's left corners
 * are nearly square (about 21 px) and only its right ones are round (about 190 px across); the
 * camera is an opaque disc in the bezel near the top right, drawn over the capture.
 */
const DUO_OUTER: Device = {
	name: "iPhone Duo, folded",
	screen: { width: 1398, height: 2034 },
	bezel: {
		file: "iPhone Duo - Night Sky - Outer Closed Portrait.png",
		size: { width: 1574, height: 2194 },
		opening: { x: 88, y: 80, width: 1398, height: 2034 },
		radii: { topLeft: 16, topRight: 160, bottomRight: 160, bottomLeft: 16 },
	},
};
/**
 * iPad Pro 13-inch (M5), portrait ("Bezel-iPad-Pro-(M5)", Space Black; Apple's file name has a
 * double quote in it). Its opening is rounded alike at every corner, about 55 px each way, and a
 * circle of 64 sits inside it.
 */
const IPAD: Device = {
	name: "iPad Pro 13-inch (M5)",
	screen: { width: 2064, height: 2752 },
	bezel: {
		file: 'iPad Pro (M5) 13" - Space Black - Portrait.png',
		size: { width: 2300, height: 3000 },
		opening: { x: 118, y: 124, width: 2064, height: 2752 },
		radii: { topLeft: 64, topRight: 64, bottomRight: 64, bottomLeft: 64 },
	},
};

/**
 * Where the phone sits on the canvas: for a device with a bezel, `width` is the bezel's. Every
 * other length is the approved iPhone canvas's (1206×2622) times `scale`: the type, the text
 * block's top and gap, the drawn frame's padding and its radii.
 */
interface FrameLayout {
	scale: number;
	phone: { x: number; y: number; width: number };
}

export interface Shot {
	/** The story's export name, the capture's and the exported image's base name. */
	id: ShotId;
	/**
	 * The shot whose row in listing.md's Screenshots table gives this one's headline and subtitle:
	 * its own id, or for a Duo or iPad version of an iPhone shot, the iPhone shot's.
	 */
	copy: CopyId;
	/** The image App Store Connect takes, in pixels. */
	canvas: Size;
	device: Device;
	layout: FrameLayout;
}

export type ShotId =
	| "reader"
	| "comments"
	| "diagram"
	| "data"
	| "duo-reader"
	| "duo-comments"
	| "duo-outer"
	| "duo-data"
	| "duo-inner"
	| "ipad-reader"
	| "ipad-comments"
	| "ipad-diagram"
	| "ipad-data";

/** The shots with a row of their own in listing.md's Screenshots table. */
type CopyId = "reader" | "comments" | "diagram" | "data" | "duo-outer" | "duo-inner";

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

const iphone = (id: ShotId & CopyId): Shot => ({
	id,
	copy: id,
	canvas: { width: 1320, height: 2868 },
	device: IPHONE,
	layout: IPHONE_LAYOUT,
});

/** iPhone Duo folded: the outer display, the phone across the canvas below the copy. */
const duoOuter = (id: ShotId, copy: CopyId): Shot => ({
	id,
	copy,
	canvas: { width: 1398, height: 2034 },
	device: DUO_OUTER,
	layout: { scale: 1, phone: { x: 69, y: 600, width: 1260 } },
});

/**
 * iPad 13": the capture is the canvas's size, so the iPad is shown smaller than life, across the
 * canvas below the copy, whose type is the approved canvas's times 1.5.
 */
const ipad = (id: ShotId, copy: CopyId): Shot => ({
	id,
	copy,
	canvas: { width: 2064, height: 2752 },
	device: IPAD,
	layout: { scale: 1.5, phone: { x: 132, y: 880, width: 1800 } },
});

export const SHOTS: readonly Shot[] = [
	iphone("reader"),
	iphone("comments"),
	iphone("diagram"),
	iphone("data"),
	duoOuter("duo-reader", "reader"),
	duoOuter("duo-comments", "comments"),
	duoOuter("duo-outer", "duo-outer"),
	duoOuter("duo-data", "data"),
	{
		id: "duo-inner",
		copy: "duo-inner",
		canvas: { width: 2853, height: 2007 },
		device: DUO_INNER,
		layout: { scale: 1.1, phone: { x: 226, y: 520, width: 2401 } },
	},
	ipad("ipad-reader", "reader"),
	ipad("ipad-comments", "comments"),
	ipad("ipad-diagram", "diagram"),
	ipad("ipad-data", "data"),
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

/** Where a bezelled device's bezel and capture sit on the canvas, in canvas pixels. */
export interface BezelGeometry {
	/** The bezel's file name in `apps/app-store/bezels/`. */
	file: string;
	bezel: Rect;
	/** The capture, filling the bezel's opening. */
	screen: Rect & { radii: Corners };
}

/** The bezel's place on the canvas, or undefined for a device without one (the iPhone). */
export function bezelGeometry(shot: Shot): BezelGeometry | undefined {
	const { bezel } = shot.device;
	if (!bezel) return undefined;
	const { phone } = shot.layout;
	const scale = phone.width / bezel.size.width;
	const { opening, radii } = bezel;
	return {
		file: bezel.file,
		bezel: {
			x: phone.x,
			y: phone.y,
			width: phone.width,
			height: bezel.size.height * scale,
		},
		screen: {
			x: phone.x + opening.x * scale,
			y: phone.y + opening.y * scale,
			width: opening.width * scale,
			height: opening.height * scale,
			radii: {
				topLeft: radii.topLeft * scale,
				topRight: radii.topRight * scale,
				bottomRight: radii.bottomRight * scale,
				bottomLeft: radii.bottomLeft * scale,
			},
		},
	};
}
