import { useEffect } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, {
	Easing,
	useAnimatedStyle,
	useSharedValue,
	withDelay,
	withSequence,
	withSpring,
	withTiming,
} from "react-native-reanimated";
import Svg, { G, Path, Rect } from "react-native-svg";
import { useUniwind } from "uniwind";
import lockup from "./lockup.json";
import {
	ANTICIPATION,
	ARROW_SCALE,
	LAUNCH_SPRING,
	RECOIL,
	REDUCED_FADE,
	REVEAL,
	WORDMARK_FADE,
} from "./motion";

const { box, tile, mark, wordmark } = lockup;
/** Points per unit of the logo's grid at the tile's size. */
const UNIT = tile.size / mark.grid;
const TILE_TRANSFORM = `translate(${tile.x} ${tile.y}) scale(${UNIT})`;

/**
 * The hash's lower bar, which the logo leaves out because the teal arrow is drawn in its place.
 * The opening draws it in white under the arrow, so once the arrow flies off the hash is whole.
 * It is the top bar (`M14 26h34` in mark.hash.d) moved down to the arrow's line (y 40) and left
 * by the strokes' slant (4 units across 36 down: 14 units lower is about 1.56 units left), and
 * it sits within the arrow's line (x 12 to 52), so it is hidden while the arrow is there.
 * @internal Exported for its tests.
 */
export const HASH_LOWER_BAR = "M12.44 40h34";
const VIEW_BOX = `0 0 ${box} ${box}`;

export interface OpeningOverlayProps {
	/** Start animating away. Until then the overlay holds still, as the launch screen does. */
	playing: boolean;
	reducedMotion: boolean;
	/** Called once the overlay has been laid out and a frame drawn, so it covers the screen. */
	onDrawn: () => void;
	/**
	 * Whether it starts with the wordmark, as the launch screen it takes over from shows it: not
	 * after Android's, which shows the tile alone (app.config.ts). Default true.
	 */
	withWordmark?: boolean;
}

/** One layer of the lockup: an SVG over the whole box, so the layers coincide. */
function Layer({ children }: { children: React.ReactNode }) {
	return (
		<Svg width={box} height={box} viewBox={VIEW_BOX} style={StyleSheet.absoluteFill}>
			{children}
		</Svg>
	);
}

/**
 * The launch screen drawn in the app: the same lockup (src/opening/lockup.json, which
 * `yarn mobile icon` writes with the launch images) on the page colour, centred in the window as
 * the launch screen centres its image. Each moving part is its own layer: the tile with the white
 * hash (whole, its lower bar under the arrow), the arrow, and the wordmark. It never takes a touch and VoiceOver never reaches it.
 */
export function OpeningOverlay({
	playing,
	reducedMotion,
	onDrawn,
	withWordmark = true,
}: OpeningOverlayProps) {
	// The app's theme, which follows the system's appearance, as the launch screen does.
	const theme = lockup.themes[useUniwind().theme === "dark" ? "dark" : "light"];
	const { width } = useWindowDimensions();
	const fade = useSharedValue(1);
	const wordmarkOpacity = useSharedValue(withWordmark ? 1 : 0);
	const arrowX = useSharedValue(0);
	const arrowScale = useSharedValue(1);
	const hashX = useSharedValue(0);

	useEffect(() => {
		if (!playing) return;
		if (reducedMotion) {
			fade.value = withTiming(0, { duration: REDUCED_FADE });
			return;
		}
		const pullBack = { duration: ANTICIPATION.duration, easing: Easing.out(Easing.cubic) };
		// Far enough that the arrow's tail, which starts left of the box's centre, clears the
		// window's right edge before the spring overshoots.
		const flight = width / 2 + box / 2;
		arrowX.value = withSequence(
			withTiming(-ANTICIPATION.distance * UNIT, pullBack),
			withSpring(flight, LAUNCH_SPRING),
		);
		arrowScale.value = withSequence(
			withTiming(ARROW_SCALE.squash, pullBack),
			withSpring(ARROW_SCALE.stretch, LAUNCH_SPRING),
		);
		hashX.value = withSequence(
			withDelay(
				ANTICIPATION.duration,
				withTiming(-RECOIL.distance * UNIT, { duration: RECOIL.duration }),
			),
			withSpring(0, LAUNCH_SPRING),
		);
		wordmarkOpacity.value = withTiming(0, {
			duration: WORDMARK_FADE,
			easing: Easing.out(Easing.quad),
		});
		fade.value = withDelay(REVEAL.delay, withTiming(0, { duration: REVEAL.duration }));
	}, [playing, reducedMotion, width, fade, wordmarkOpacity, arrowX, arrowScale, hashX]);

	const fadeStyle = useAnimatedStyle(() => ({ opacity: fade.value }));
	const hashStyle = useAnimatedStyle(() => ({ transform: [{ translateX: hashX.value }] }));
	const arrowStyle = useAnimatedStyle(() => ({
		transform: [{ translateX: arrowX.value }, { scaleX: arrowScale.value }],
	}));
	const wordmarkStyle = useAnimatedStyle(() => ({ opacity: wordmarkOpacity.value }));

	return (
		<Animated.View
			testID="opening"
			pointerEvents="none"
			accessible={false}
			accessibilityElementsHidden={true}
			importantForAccessibility="no-hide-descendants"
			onLayout={() => requestAnimationFrame(onDrawn)}
			style={[styles.screen, { backgroundColor: theme.page }, fadeStyle]}
		>
			<View testID="opening-lockup" style={styles.box}>
				<Animated.View testID="opening-hash" style={[StyleSheet.absoluteFill, hashStyle]}>
					<Layer>
						<G transform={TILE_TRANSFORM}>
							<Rect
								width={mark.grid}
								height={mark.grid}
								rx={mark.tile.radius}
								fill={mark.tile.color}
							/>
							<Path
								d={mark.hash.d}
								stroke={mark.hash.color}
								strokeWidth={mark.strokeWidth}
								strokeLinecap="round"
								strokeLinejoin="round"
								fill="none"
							/>
							<Path
								d={HASH_LOWER_BAR}
								stroke={mark.hash.color}
								strokeWidth={mark.strokeWidth}
								strokeLinecap="round"
								fill="none"
							/>
						</G>
					</Layer>
				</Animated.View>
				<Animated.View testID="opening-arrow" style={[StyleSheet.absoluteFill, arrowStyle]}>
					<Layer>
						<G transform={TILE_TRANSFORM}>
							<Path
								d={mark.arrow.d}
								stroke={mark.arrow.color}
								strokeWidth={mark.strokeWidth}
								strokeLinecap="round"
								strokeLinejoin="round"
								fill="none"
							/>
						</G>
					</Layer>
				</Animated.View>
				<Animated.View testID="opening-wordmark" style={[StyleSheet.absoluteFill, wordmarkStyle]}>
					<Layer>
						<Path d={wordmark.mdx} fill={theme.mdx} />
						<Path d={wordmark.serve} fill={theme.serve} />
					</Layer>
				</Animated.View>
			</View>
		</Animated.View>
	);
}

const styles = StyleSheet.create({
	// The whole window, not its safe area: the launch screen centres its image in the window.
	screen: {
		position: "absolute",
		top: 0,
		right: 0,
		bottom: 0,
		left: 0,
		alignItems: "center",
		justifyContent: "center",
	},
	box: { width: box, height: box, overflow: "visible" },
});
