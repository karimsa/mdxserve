import { Host, ListItem, ModalBottomSheet, Text } from "@expo/ui/jetpack-compose";
import { clickable, onSizeChanged } from "@expo/ui/jetpack-compose/modifiers";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Dimensions, StyleSheet, View, type HostInstance } from "react-native";
import Animated, { FadeIn, useReducedMotion } from "react-native-reanimated";
import { useResolveClassNames } from "uniwind";
import { DURATIONS } from "@mdxserve/ui/tokens/springs";
import {
	ActionSheetContext,
	ActionSheetShownContext,
	type ActionSheetRequest,
	type SheetSubject,
	type ShowActionSheet,
	type SubjectView,
} from "./action-sheet";
import { SCRIM } from "../scrim";
import { visibleBox, type Box } from "./subject-box";

type Shown = ActionSheetRequest & {
	onChoice: (index: number) => void;
	key: number;
	/** What the list is about. */
	subject: SheetSubject | null;
	/**
	 * Where the subject shows, once the sheet's height is known and the subject has been moved
	 * clear of it; null until then, when the whole screen is dimmed.
	 */
	hole: Box | null;
};

/** The room left between the subject and the sheet's top edge, or the scroller's top. */
const MARGIN = 12;
/** How long the sheet's height must hold before it is taken as its height, in ms. */
const SETTLE = 60;
/** How long to wait for the sheet's height at all before picking the subject out where it is. */
const NO_HEIGHT = 500;

/**
 * Where the sheet's top edge comes to rest, in points from the screen's top, given its height:
 * Material opens a sheet taller than half the screen at half height.
 */
function sheetTop(height: number): number {
	const screenHeight = Dimensions.get("window").height;
	return screenHeight - Math.min(height, screenHeight / 2);
}

/**
 * Calls `done` once `view` has moved from `from` (its top before a scroll, which starts a few
 * frames later) and come to rest: the same top for three frames. A view that does not move
 * within 30 frames (its scroller could not) or never rests within 90 is taken as it is.
 */
function whenMoved(view: SubjectView, from: number, done: () => void) {
	let last = from;
	let moved = false;
	let still = 0;
	let frames = 0;
	const check = () => {
		const top = view.getBoundingClientRect().y;
		moved ||= top !== from;
		still = moved && top === last ? still + 1 : 0;
		last = top;
		frames += 1;
		if (still >= 3 || (!moved && frames >= 30) || frames >= 90) done();
		else requestAnimationFrame(check);
	};
	requestAnimationFrame(check);
}

/** The rounding of the picked-out cell, in dp, as iOS rounds a lifted one. */
const CORNER_RADIUS = 8;
/** The width of the accent ring around it. */
const RING = 2;
/** How far the scrim reaches past the subject on every side: beyond any phone's screen. */
const REACH = 4000;

/**
 * The screen dimmed around the list's subject, which stays at full brightness inside an accent
 * ring: Android's counterpart to iOS lifting a cell into its context menu. The scrim is one view
 * whose border reaches past every edge of the screen and whose rounded inside is the hole, so the
 * subject is the real view, never a copy. It is drawn in the app's own window, under the sheet's,
 * so it takes no touch: a tap outside, a swipe or back reaches the sheet as before.
 */
function Spotlight({ hole }: { hole: Box | null }) {
	const scrim = useResolveClassNames(SCRIM).backgroundColor;
	const ring = useResolveClassNames("border-border-accent").borderColor;
	const reducedMotion = useReducedMotion();
	const frame = useRef<HostInstance>(null);
	// The subject was measured from the root view; this layer may sit below its top.
	const [origin, setOrigin] = useState<{ x: number; y: number } | null>(null);
	useLayoutEffect(() => {
		const own = frame.current?.getBoundingClientRect?.();
		setOrigin({ x: own?.x ?? 0, y: own?.y ?? 0 });
	}, []);
	const left = (hole?.x ?? 0) - (origin?.x ?? 0);
	const top = (hole?.y ?? 0) - (origin?.y ?? 0);
	// Nothing is drawn until the layer knows where it is, before the first frame.
	return (
		// The opacity is on a layer the screen's size, never on the scrim itself, whose reach is
		// larger than any texture Android would draw it into.
		<Animated.View
			ref={frame}
			entering={reducedMotion ? undefined : FadeIn.duration(DURATIONS.base)}
			pointerEvents="none"
			importantForAccessibility="no-hide-descendants"
			style={[StyleSheet.absoluteFill, styles.clip]}
			testID="action-sheet-spotlight"
		>
			{origin && !hole ? (
				<View style={[StyleSheet.absoluteFill, { backgroundColor: scrim as string }]} />
			) : null}
			{origin && hole ? (
				<>
					<View
						style={{
							position: "absolute",
							left: left - REACH,
							top: top - REACH,
							width: hole.width + 2 * REACH,
							height: hole.height + 2 * REACH,
							borderWidth: REACH,
							borderRadius: REACH + CORNER_RADIUS,
							borderColor: scrim as string,
						}}
					/>
					<View
						testID="action-sheet-subject"
						style={{
							position: "absolute",
							left,
							top,
							width: hole.width,
							height: hole.height,
							borderWidth: RING,
							borderRadius: CORNER_RADIUS,
							borderColor: ring as string,
						}}
					/>
				</>
			) : null}
		</Animated.View>
	);
}

const styles = StyleSheet.create({ clip: { overflow: "hidden" } });

/**
 * Android's list of choices: a Material bottom sheet of the options, in the theme's colours,
 * the title above them. The cancel option is not drawn: a swipe down, a tap outside or the
 * system back gesture cancels, as the sheet's own controls do. A choice that shows another
 * list (a table cell's submenu) replaces this one. A list about a view (a table cell's) dims
 * the screen around that view in place of the sheet's own scrim (`Spotlight`); any other keeps
 * Material's scrim. Once the sheet's height is known, a subject it would cover is scrolled clear
 * of it where its scroller allows (`keepAbove`), and only then picked out, where it has come to
 * rest; until then the whole screen is dimmed.
 */
export function ActionSheetHost({ children }: { children: ReactNode }) {
	const [shown, setShown] = useState<Shown | null>(null);
	const surface = useResolveClassNames("bg-surface-raised").backgroundColor;
	const text = useResolveClassNames("text-text-heading").color;
	const muted = useResolveClassNames("text-text-muted").color;
	const reducedMotion = useReducedMotion();
	const shownRef = useRef(shown);
	shownRef.current = shown;
	const settle = useRef<ReturnType<typeof setTimeout> | null>(null);

	const keys = useRef(0);
	const show = useCallback<ShowActionSheet>((request, onChoice, subject) => {
		keys.current += 1;
		const key = keys.current;
		// Without word of the sheet's height, the subject is picked out where it is.
		if (subject) sheetHeightRef.current(key, null, NO_HEIGHT);
		// The list last drawn, read outside the update: a submenu's list is shown by the choice that
		// closes its parent, whose `setShown(null)` is queued first, so an updater would see null.
		const previous = shownRef.current;
		setShown({
			...request,
			onChoice,
			key,
			subject: subject ?? null,
			// A submenu's list over the same subject keeps it picked out until it is placed again.
			hole: subject && previous?.subject?.view === subject.view ? previous.hole : null,
		});
	}, []);
	const setHole = (key: number, hole: Box | null) =>
		setShown((previous) => (previous?.key === key ? { ...previous, hole } : previous));
	/**
	 * Picks the subject out, first scrolling it clear of a sheet `height` tall (null: unknown) when
	 * that would cover it.
	 */
	const place = (key: number, height: number | null) => {
		const current = shownRef.current;
		if (current?.key !== key || !current.subject) return;
		const { view, keepAbove } = current.subject;
		if (typeof view.getBoundingClientRect !== "function") return;
		const box = view.getBoundingClientRect();
		const limit = height === null ? Number.POSITIVE_INFINITY : sheetTop(height);
		const scrolling =
			keepAbove !== null &&
			box.y + box.height + MARGIN > limit &&
			keepAbove(
				{ top: box.y - MARGIN, bottom: box.y + box.height + MARGIN },
				limit,
				!reducedMotion,
			);
		if (scrolling) {
			// Dimmed whole while it moves, and picked out where it comes to rest.
			setHole(key, null);
			whenMoved(view, box.y, () => setHole(key, visibleBox(view)));
		} else setHole(key, visibleBox(view));
	};
	/** The sheet's last reported height, to place the subject again when the window changes. */
	const lastHeight = useRef<number | null>(null);
	// The sheet reports its height a few times as it lays out; the last one is taken.
	const sheetHeight = (key: number, height: number | null, wait: number) => {
		lastHeight.current = height;
		if (settle.current) clearTimeout(settle.current);
		settle.current = setTimeout(() => place(key, height), wait);
	};
	const sheetHeightRef = useRef(sheetHeight);
	sheetHeightRef.current = sheetHeight;
	// A window that changes size (split screen, a fold) moves the subject: it is placed again.
	const placedKey = shown?.subject ? shown.key : null;
	useEffect(() => {
		if (placedKey === null) return;
		const subscription = Dimensions.addEventListener("change", () =>
			sheetHeightRef.current(placedKey, lastHeight.current, SETTLE),
		);
		return () => subscription.remove();
	}, [placedKey]);
	const choose = (index: number) => {
		if (!shown) return;
		setShown(null);
		shown.onChoice(index);
	};
	return (
		<ActionSheetContext value={show}>
			<ActionSheetShownContext value={shown !== null}>{children}</ActionSheetShownContext>
			{/* Unkeyed, so a submenu's list over the same cell keeps the screen dimmed and the cell
			    picked out where it was until the new list places it again. */}
			{shown?.subject ? <Spotlight hole={shown.hole} /> : null}
			{shown ? (
				<Host matchContents={true} key={shown.key}>
					<ModalBottomSheet
						onDismissRequest={() => choose(shown.cancelButtonIndex)}
						containerColor={surface}
						scrimColor={shown.subject ? "transparent" : undefined}
						contentColor={text}
						modifiers={
							shown.subject
								? [onSizeChanged((size) => sheetHeight(shown.key, size.height, SETTLE))]
								: undefined
						}
					>
						{shown.title ? (
							<ListItem colors={{ containerColor: surface, contentColor: muted }}>
								<ListItem.HeadlineContent>
									<Text color={muted}>{shown.title}</Text>
								</ListItem.HeadlineContent>
							</ListItem>
						) : null}
						{shown.options.map((option, index) =>
							index === shown.cancelButtonIndex ? null : (
								<ListItem
									key={index}
									colors={{ containerColor: surface, contentColor: text }}
									modifiers={[clickable(() => choose(index))]}
								>
									<ListItem.HeadlineContent>
										<Text color={text}>{option}</Text>
									</ListItem.HeadlineContent>
								</ListItem>
							),
						)}
					</ModalBottomSheet>
				</Host>
			) : null}
		</ActionSheetContext>
	);
}
