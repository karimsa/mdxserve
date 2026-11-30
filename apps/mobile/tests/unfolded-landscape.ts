import { beforeEach } from "@jest/globals";
import { Dimensions } from "react-native";

/** The unfolded iPhone Duo's inner display held in landscape, in points. */
const UNFOLDED_LANDSCAPE = { width: 951, height: 669, scale: 3, fontScale: 1 };

/**
 * Lays every test in the file out in the unfolded display held in landscape, the window where
 * the comments are a column beside the document (src/comments/placement.ts). Jest's own window
 * is a portrait phone's, where they are a sheet.
 */
export function inUnfoldedLandscape(): void {
	beforeEach(() => {
		Dimensions.set({ window: UNFOLDED_LANDSCAPE, screen: UNFOLDED_LANDSCAPE });
	});
}
