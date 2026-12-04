import { createContext, use, useMemo, useRef, useState, type ReactNode } from "react";
import { Animated, View } from "react-native";

export interface CodeScrollerProps {
	/** What the lines are, for VoiceOver: "Parameters, code". */
	label: string;
	children: ReactNode;
}

interface Scroll {
	/** How far the lines are scrolled sideways, never less than 0 (the bounce at the left edge). */
	offset: Animated.AnimatedInterpolation<number>;
	/** The width of the scroller's window onto the lines. */
	width: number;
}

const ScrollContext = createContext<Scroll | null>(null);

/**
 * The lines of Example or Code, which scroll sideways together in a horizontal scroll view, at
 * least as wide as the frame. What `Pinned` holds moves with the scroll so it stays where it is,
 * as `position: sticky` keeps it on the web (CodeScroller.web.tsx), on the native driver, so it
 * never lags the lines.
 */
export function CodeScroller({ label, children }: CodeScrollerProps) {
	const scrollX = useRef(new Animated.Value(0)).current;
	const [width, setWidth] = useState(0);
	// Made once: a new interpolation on every change of width would detach and attach every
	// pinned mark's native animation while the window is resizing (an unfolding phone).
	const offset = useRef(
		scrollX.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolateLeft: "clamp" }),
	).current;
	const scroll = useMemo<Scroll>(() => ({ offset, width }), [offset, width]);
	// Made once too: a new event on each render (each change of width) would detach the scroll
	// view's native event and attach another.
	const onScroll = useRef(
		Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], { useNativeDriver: true }),
	).current;
	return (
		<View className="bg-code-bg">
			<Animated.ScrollView
				horizontal
				accessibilityLabel={label}
				showsHorizontalScrollIndicator
				scrollEventThrottle={16}
				onScroll={onScroll}
				onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
				contentContainerStyle={{ minWidth: width }}
			>
				<ScrollContext value={scroll}>{children}</ScrollContext>
			</Animated.ScrollView>
		</View>
	);
}

/**
 * Kept at the left edge of the scroller's window while the lines scroll under it: a line's mark,
 * or, with `wrap`, a note on its own row, which also wraps at the window's width.
 */
export function Pinned({ children, wrap = false }: { children: ReactNode; wrap?: boolean }) {
	const scroll = use(ScrollContext);
	if (!scroll) return children;
	return (
		<Animated.View
			style={{
				transform: [{ translateX: scroll.offset }],
				zIndex: 1,
				...(wrap && scroll.width > 0 ? { maxWidth: scroll.width } : {}),
			}}
		>
			{children}
		</Animated.View>
	);
}
