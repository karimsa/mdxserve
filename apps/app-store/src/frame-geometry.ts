/**
 * Where a store image's phone sits and every box a frame draws, for any store: the canvas, the
 * device's screen and a layout on the approved canvas's scale. `apps/app-store` and
 * `apps/play-store` each list their own shots and devices; this file only does the arithmetic.
 */

export interface Size {
	width: number;
	height: number;
}

export interface Rect {
	x: number;
	y: number;
	width: number;
	height: number;
}

/**
 * Where the phone sits on the canvas: for a device with a bezel, `width` is the bezel's. Every
 * other length is the approved iPhone canvas's (1206×2622) times `scale`: the type, the text
 * block's top and gap, the drawn frame's padding and its radii.
 */
export interface FrameLayout {
	scale: number;
	phone: { x: number; y: number; width: number };
}

/**
 * How the drawn phone differs from the default (an iPhone's: a thick slab with big corners and
 * no camera). Lengths are on the approved canvas, before `FrameLayout.scale`, except the
 * camera's, which are in the capture's own pixels (the camera sits over the capture).
 */
export interface DrawnPhoneStyle {
	padding: number;
	phoneRadius: number;
	screenRadius: number;
	/** A round camera cut-out, centred across the screen, over the capture. */
	camera?: { diameter: number; top: number };
}

/** What a frame needs to know about a shot. */
export interface FrameShot {
	/** The story's export name, the capture's and the exported image's base name. */
	id: string;
	/** The image the store takes, in pixels. */
	canvas: Size;
	device: { name: string; screen: Size };
	layout: FrameLayout;
	/** The drawn phone's look; without it, the default one. */
	drawn?: DrawnPhoneStyle;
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
	/** The drawn camera cut-out, in canvas pixels, when the phone has one. */
	camera?: Rect;
}

export function frameGeometry(shot: FrameShot): FrameGeometry {
	const { scale, phone } = shot.layout;
	const drawn = shot.drawn;
	const padding = (drawn?.padding ?? BASE.padding) * scale;
	const screenWidth = phone.width - 2 * padding;
	const screenHeight = (screenWidth * shot.device.screen.height) / shot.device.screen.width;
	const screenX = phone.x + padding;
	const screenY = phone.y + padding;
	// The capture is drawn at screenWidth / its own width of a canvas pixel per pixel.
	const captureScale = screenWidth / shot.device.screen.width;
	const camera = drawn?.camera
		? {
				x: screenX + screenWidth / 2 - (drawn.camera.diameter * captureScale) / 2,
				y: screenY + drawn.camera.top * captureScale,
				width: drawn.camera.diameter * captureScale,
				height: drawn.camera.diameter * captureScale,
			}
		: undefined;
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
			radius: (drawn?.phoneRadius ?? BASE.phoneRadius) * scale,
		},
		screen: {
			x: screenX,
			y: screenY,
			width: screenWidth,
			height: screenHeight,
			radius: (drawn?.screenRadius ?? BASE.screenRadius) * scale,
		},
		...(camera && { camera }),
	};
}
