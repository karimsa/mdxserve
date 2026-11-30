import { requireOptionalNativeModule } from "expo";
import { OrientationLock } from "expo-screen-orientation/build/ScreenOrientation.types";
import { useEffect, useRef } from "react";
import { useWindowDimensions } from "react-native";
import { WIDE_WINDOW } from "./vertical-bar";

/**
 * How long the display's width must hold before the lock follows it: a fold or unfold resizes
 * the window more than once on its way, and each lock rotates the app.
 */
const SETTLE_MS = 300;

/**
 * The app runs in portrait on a phone and turns on a display wide enough in portrait for the
 * top bar (an unfolded iPhone Duo). Info.plist allows every orientation but upside down
 * (`orientation: "default"` in app.config.ts): a portrait-only app is shown turned on the
 * unfolded display in landscape, where iOS keeps the vertical bar whatever the app asks
 * (src/vertical-bar.ts). This locks a phone back to portrait, as it was.
 *
 * The display is judged by its shorter side, so a phone held in landscape (932×430) still
 * counts as narrow. The first lock is at once; a change waits for the size to settle. Through
 * expo-screen-orientation's native module, looked up without importing the package's entry
 * (which throws without it): a build made before the module was added does nothing.
 */
export function useOrientationLock(): void {
	const { width, height } = useWindowDimensions();
	const wide = Math.min(width, height) >= WIDE_WINDOW;
	const applied = useRef<boolean | null>(null);
	useEffect(() => {
		if (applied.current === wide) return;
		const orientation = requireOptionalNativeModule<{
			lockAsync?: (lock: OrientationLock) => Promise<void>;
		}>("ExpoScreenOrientation");
		const lockAsync = orientation?.lockAsync;
		if (typeof lockAsync !== "function") return;
		const apply = () => {
			applied.current = wide;
			// `DEFAULT` is every orientation Info.plist allows. A lock that fails leaves the last.
			Promise.resolve()
				.then(() =>
					lockAsync.call(orientation, wide ? OrientationLock.DEFAULT : OrientationLock.PORTRAIT_UP),
				)
				.catch(() => {});
		};
		if (applied.current === null) {
			apply();
			return;
		}
		const timer = setTimeout(apply, SETTLE_MS);
		return () => clearTimeout(timer);
	}, [wide]);
}
