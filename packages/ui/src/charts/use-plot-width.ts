import { useEffect, useRef, useState } from "react";
import { Animated, type LayoutChangeEvent } from "react-native";
import { useReducedMotion } from "../primitives/motion";
import { SPRINGS } from "../tokens/springs";

/** The plot body's horizontal padding (`p-4` on each side), which its measured width
    includes. */
const BODY_INSET = 32;

/** A drawn width within half a point of the card's, moving under 20 points a second, has
    arrived: the last step is too small to see, and the chart stops redrawing sooner. */
const REST = { restDisplacementThreshold: 0.5, restSpeedThreshold: 20 };

export interface PlotWidth {
	/** The width to draw the plot at, or null until the card has been laid out. */
	width: number | null;
	/** Goes on the plot body, whose layout gives the width. */
	onLayout?: (event: LayoutChangeEvent) => void;
}

/**
 * The width the app draws a chart at: the plot body's laid out width, less its padding, so the
 * type stays at its own size. The first width is drawn as it is. A later one (a window that
 * changes size, as an iPhone Duo folding or unfolding) is reached with the glide spring, the
 * chart redrawn at each width on the way, so the bars, axis and labels move with the card
 * instead of jumping in one frame. With Reduce Motion it is drawn at once.
 */
export function usePlotWidth(): PlotWidth {
	const [width, setWidth] = useState<number | null>(null);
	const reduced = useReducedMotion();
	const drawn = useRef(new Animated.Value(0)).current;
	const target = useRef<number | null>(null);

	useEffect(() => {
		const listener = drawn.addListener(({ value }) => setWidth(value));
		return () => {
			drawn.removeListener(listener);
			drawn.stopAnimation();
		};
	}, [drawn]);

	const onLayout = (event: LayoutChangeEvent) => {
		const next = Math.floor(event.nativeEvent.layout.width) - BODY_INSET;
		if (next <= 0 || next === target.current) return;
		const first = target.current === null;
		target.current = next;
		if (first || reduced) {
			drawn.stopAnimation();
			drawn.setValue(next);
			return;
		}
		Animated.spring(drawn, {
			toValue: next,
			...SPRINGS.glide,
			...REST,
			useNativeDriver: false,
		}).start();
	};

	return { width, onLayout };
}
