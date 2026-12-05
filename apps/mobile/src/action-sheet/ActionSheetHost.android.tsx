import { Host, ListItem, ModalBottomSheet, Text } from "@expo/ui/jetpack-compose";
import { clickable } from "@expo/ui/jetpack-compose/modifiers";
import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { StyleSheet, View, type HostInstance } from "react-native";
import Animated, { FadeIn, useReducedMotion } from "react-native-reanimated";
import { useResolveClassNames } from "uniwind";
import { DURATIONS } from "@mdxserve/ui/tokens/springs";
import {
	ActionSheetContext,
	ActionSheetShownContext,
	type ActionSheetRequest,
	type ShowActionSheet,
} from "./action-sheet";
import { SCRIM } from "../scrim";
import { visibleBox, type Box } from "./subject-box";

type Shown = ActionSheetRequest & {
	onChoice: (index: number) => void;
	key: number;
	/** Where the list's subject is on screen, measured as the list opens. */
	subject: Box | null;
};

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
function Spotlight({ subject }: { subject: Box }) {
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
	const left = subject.x - (origin?.x ?? 0);
	const top = subject.y - (origin?.y ?? 0);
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
			{origin ? (
				<>
					<View
						style={{
							position: "absolute",
							left: left - REACH,
							top: top - REACH,
							width: subject.width + 2 * REACH,
							height: subject.height + 2 * REACH,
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
							width: subject.width,
							height: subject.height,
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
 * Material's scrim.
 */
export function ActionSheetHost({ children }: { children: ReactNode }) {
	const [shown, setShown] = useState<Shown | null>(null);
	const surface = useResolveClassNames("bg-surface-raised").backgroundColor;
	const text = useResolveClassNames("text-text-heading").color;
	const muted = useResolveClassNames("text-text-muted").color;
	const show = useCallback<ShowActionSheet>((request, onChoice, subject) => {
		const box = subject ? visibleBox(subject) : null;
		setShown((previous) => ({ ...request, onChoice, key: (previous?.key ?? 0) + 1, subject: box }));
	}, []);
	const choose = (index: number) => {
		if (!shown) return;
		setShown(null);
		shown.onChoice(index);
	};
	return (
		<ActionSheetContext value={show}>
			<ActionSheetShownContext value={shown !== null}>{children}</ActionSheetShownContext>
			{/* Unkeyed, so a submenu's list over the same cell keeps the screen dimmed. */}
			{shown?.subject ? <Spotlight subject={shown.subject} /> : null}
			{shown ? (
				<Host matchContents={true} key={shown.key}>
					<ModalBottomSheet
						onDismissRequest={() => choose(shown.cancelButtonIndex)}
						containerColor={surface}
						scrimColor={shown.subject ? "transparent" : undefined}
						contentColor={text}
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
