import { AndroidHaptics, performAndroidHapticsAsync } from "expo-haptics";

/**
 * The tick a touch and hold gives as it opens something: Android's own long-press feedback
 * (`View.performHapticFeedback`), which needs no permission (the app blocks `VIBRATE`) and
 * follows the system's touch feedback setting. React Native's long press gives none. A build
 * without the native module (one made before it) stays silent.
 */
export function longPressTick(): void {
	performAndroidHapticsAsync(AndroidHaptics.Long_Press).catch(() => {});
}
