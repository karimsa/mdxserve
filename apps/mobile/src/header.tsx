import { useRef, type ComponentProps } from "react";
import { Platform, StyleSheet, useWindowDimensions, View } from "react-native";
import { BlurView } from "expo-blur";
import type { Stack } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useUniwind } from "uniwind";
import { Wordmark } from "@mdxserve/ui/brand/Wordmark";
import { WIDE_WINDOW } from "./vertical-bar";

type StackOptions = Extract<NonNullable<ComponentProps<typeof Stack>["screenOptions"]>, object>;

/**
 * Stands in for the centred title so iOS does not draw the screen's `title` beside the
 * wordmark. It takes no room; VoiceOver still reads the title from it.
 */
function SilentTitle({ children }: { children: string }) {
	return <View accessible={true} accessibilityRole="header" accessibilityLabel={children} />;
}

/**
 * The header every tab's stack uses: the wordmark at the leading edge, after the back item
 * when there is one, drawn as a plain view (`hidesSharedBackground`, iOS 26 and later) so iOS
 * puts no glass bubble behind it, and no visible title. The back item has no title, so the
 * wordmark sits in the same place on every screen. Each screen still sets `title`, which the
 * back menu and VoiceOver read. Android draws no `unstable_headerLeftItems`, so there the
 * wordmark is the `headerLeft`, which Android puts after the back arrow.
 */
const WORDMARK_HEADER = {
	unstable_headerLeftItems: () => [
		{ type: "custom", element: <Wordmark />, hidesSharedBackground: true },
	],
	headerLeft: Platform.OS === "android" ? () => <Wordmark /> : undefined,
	headerBackVisible: true,
	headerTitle: SilentTitle,
	headerBackButtonDisplayMode: "minimal",
} satisfies StackOptions;

/**
 * How much of the page colour (`--surface-page`) lies over the blur behind the bar: the one
 * number to tune from how the bar looks on a device. Lower shows more of the content beneath.
 */
const BAR_TINT_OPACITY = 0.6;
/** How strongly the content under the bar is blurred, from 1 to 100 (expo-blur's `intensity`). */
const BAR_BLUR_INTENSITY = 40;

/** Below this much of the bar showing, the background is gone, so no strip is left behind. */
const BAR_GONE_BELOW = 0.35;
/** At this much of the bar showing and above, the background is whole. */
const BAR_WHOLE_FROM = 0.75;

/**
 * The background's opacity for a bar `height` points tall, whose tallest was `tallest`, under a
 * top inset of `top`. On iOS 27 the bar minimizes as the reader scrolls down and its reported
 * height shrinks with it, but not to nothing: on a folded iPhone Duo it goes from 82 points to
 * 24. The background fades with the bar and is gone before the bar stops shrinking.
 *
 * @internal Exported for its tests.
 */
export function barBackgroundOpacity(height: number, tallest: number, top: number): number {
	const room = tallest - top;
	if (room <= 0) return 1;
	const showing = (height - top) / room;
	return Math.min(1, Math.max(0, (showing - BAR_GONE_BELOW) / (BAR_WHOLE_FROM - BAR_GONE_BELOW)));
}

/**
 * The background's opacity and, when it must outlast the bar's own height, its height. In a
 * narrow window a folded iPhone Duo moves the bar's items into its vertical bar, so as the bar
 * minimizes nothing is left across the top and the background fades with it
 * (`barBackgroundOpacity`). In a wide window (`WIDE_WINDOW`: an unfolded Duo, whose vertical bar
 * is off) the minimized bar still draws its items across the top, over the content, so the
 * background stays whole and as tall as the bar at its tallest.
 *
 * @internal Exported for its tests.
 */
export function barBackgroundLayout(
	height: number,
	tallest: number,
	top: number,
	wide: boolean,
): { opacity: number; height: number | undefined } {
	if (wide) return { opacity: 1, height: Math.max(height, tallest) };
	return { opacity: barBackgroundOpacity(height, tallest, top), height: undefined };
}

/**
 * The bar's background, drawn by the app: content under the bar blurred, with the page colour
 * over it at `BAR_TINT_OPACITY`. React Navigation lays it out over the status bar and the bar,
 * the screen's full width, and it takes no touches, so the bar's items above it keep theirs. In
 * a narrow window it fades out as the bar minimizes; in a wide one it stays (`barBackgroundLayout`).
 */
function BarBackground() {
	const dark = useUniwind().theme === "dark";
	const height = useHeaderHeight();
	const top = useSafeAreaInsets().top;
	const wide = useWindowDimensions().width >= WIDE_WINDOW;
	// The tallest bar in this width: unfolding or folding starts again from the bar now.
	const tallest = useRef({ wide, height });
	if (tallest.current.wide !== wide) tallest.current = { wide, height };
	tallest.current.height = Math.max(tallest.current.height, height);
	const layout = barBackgroundLayout(height, tallest.current.height, top, wide);
	return (
		<View
			pointerEvents="none"
			style={[
				layout.height === undefined
					? StyleSheet.absoluteFill
					: { position: "absolute", top: 0, left: 0, right: 0, height: layout.height },
				{ opacity: layout.opacity },
			]}
			testID="header-background"
		>
			<BlurView
				tint={dark ? "dark" : "light"}
				intensity={BAR_BLUR_INTENSITY}
				style={StyleSheet.absoluteFill}
			/>
			<View
				style={[StyleSheet.absoluteFill, { opacity: BAR_TINT_OPACITY }]}
				className="bg-surface-page"
			/>
		</View>
	);
}

/**
 * Whether screens run up under the bar. On iOS the bar is translucent and scroll views inset
 * themselves under it (`contentInsetAdjustmentBehavior="automatic"`). Android has no such
 * inset, so there the bar is opaque and each screen starts below it.
 */
export const CONTENT_UNDER_BAR = Platform.OS === "ios";

/**
 * `WORDMARK_HEADER` on a translucent bar the app draws itself (`BarBackground`): the native
 * header stays fully transparent, because react-native-screens draws any header colour that is
 * not fully transparent as an opaque bar (`configureWithOpaqueBackground`). The header is
 * transparent on every iOS version, so content starts below the bar the same way everywhere:
 * scroll views inset themselves under it (`contentInsetAdjustmentBehavior="automatic"`). iOS 26's
 * own scroll edge effect at the top is off, since the background does its job and the two would
 * stack. On Android (`CONTENT_UNDER_BAR` false) the bar is not transparent and its background is
 * the plain page colour, which React Navigation lays out above the screen, not over it.
 */
export const WORDMARK_HEADER_ON_GLASS = {
	...WORDMARK_HEADER,
	headerTransparent: CONTENT_UNDER_BAR,
	headerBackground: CONTENT_UNDER_BAR
		? () => <BarBackground />
		: () => <View style={StyleSheet.absoluteFill} className="bg-surface-page" />,
	scrollEdgeEffects: { top: "hidden" },
} satisfies StackOptions;
