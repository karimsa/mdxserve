import { WIDE_WINDOW } from "../vertical-bar";

/** The comments panel's width beside the document. */
export const PANEL_WIDTH = 360;

/**
 * Where the comments go: a column beside the document in a window that is wide (from the width
 * the navigation moves to the top bar) and wider than it is tall, such as an unfolded iPhone Duo
 * held in landscape; a sheet over the document anywhere else, an unfolded Duo held in portrait
 * and a folded one included. Decided from the window's size, never from the device.
 */
export function panelPlacement(window: { width: number; height: number }): "sheet" | "beside" {
	return window.width >= WIDE_WINDOW && window.width > window.height ? "beside" : "sheet";
}
