import { requireOptionalNativeModule } from "expo";
import { useWindowDimensions } from "react-native";
import type { VerticalBarBehaviorIOS } from "expo-status-bar";

/**
 * The narrowest window, in points, that gets a horizontal top bar. A folded iPhone Duo's outer
 * display (and any phone in portrait) is narrower; its unfolded inner display is wider.
 */
export const WIDE_WINDOW = 600;

/**
 * Whether iOS may move the status bar and the navigation items into a vertical bar beside the
 * content (iOS 27.1, iPhone Duo). In a narrow window the vertical bar leaves the content the
 * most room; in a wide one the items belong in the top bar (`'disabled'`, through
 * `UIViewController.preferredVerticalBarBehavior`). `sheetCoversBar` is true while a sheet is
 * lifted to full height: it then covers the vertical bar, so the clock moves to the top over
 * the sheet, as other apps' comment sheets do; at a lower height the bar stays beside the
 * document. Decided from the window's width and the sheet, never from the device model, and
 * only once the native module can apply it: an Expo Go built before expo-status-bar 58.0.4 has
 * no `setVerticalBarBehavior`, and the bar then stays automatic.
 */
export function useVerticalBarBehavior(sheetCoversBar: boolean): VerticalBarBehaviorIOS {
	const { width } = useWindowDimensions();
	return verticalBarBehavior(width, sheetCoversBar, canSetVerticalBarBehavior());
}

/** @internal Exported for its tests. */
export function verticalBarBehavior(
	width: number,
	sheetCoversBar: boolean,
	canSet: boolean,
): VerticalBarBehaviorIOS {
	return (width >= WIDE_WINDOW || sheetCoversBar) && canSet ? "disabled" : "automatic";
}

function canSetVerticalBarBehavior(): boolean {
	const statusBar = requireOptionalNativeModule<{ setVerticalBarBehavior?: unknown }>(
		"ExpoStatusBar",
	);
	return typeof statusBar?.setVerticalBarBehavior === "function";
}
