import { useContext, useEffect, useState } from "react";
import { BackHandler, Keyboard, Pressable, StyleSheet, View } from "react-native";
import { HeaderHeightContext } from "expo-router/react-navigation";
import Animated, { FadeIn, FadeOut, Keyframe, useReducedMotion } from "react-native-reanimated";
import { Icon } from "@mdxserve/ui/primitives/Icon";
import { Text } from "@mdxserve/ui/primitives/Text";
import { DURATIONS } from "@mdxserve/ui/tokens/springs";
import { useActionSheetShown } from "../action-sheet/action-sheet";
import { SCRIM } from "../scrim";
import { commentsLabel, type DocumentActionsProps } from "./document-actions";

/** Android shows a document's Comments and Contents in a floating menu, not in its header. */
export const ACTIONS_IN_HEADER = false;

/**
 * Room added below the document's last line, so it scrolls clear of the floating button: with
 * the 32 dp the document already leaves, the button's 16 dp margin below, its 56 dp and 16 dp
 * above it.
 */
export const ACTIONS_CLEARANCE = 56;

interface Action {
	key: string;
	/** The words beside its button. */
	title: string;
	/** What TalkBack reads. */
	label: string;
	icon: string;
	run: () => void;
}

/** A small button rises 8 dp into place as it fades in, as Material's speed dial items do. */
const ENTER = new Keyframe({
	0: { opacity: 0, transform: [{ translateY: 8 }, { scale: 0.9 }] },
	100: { opacity: 1, transform: [{ translateY: 0 }, { scale: 1 }] },
}).duration(DURATIONS.base);
const EXIT = FadeOut.duration(DURATIONS.fast);
/** A fade alone: the small buttons with reduced motion, and the scrim always. */
const FADE_IN = FadeIn.duration(DURATIONS.base);

/** Whether the keyboard is up: the floating button never sits over it. */
function useKeyboardShown(): boolean {
	const [shown, setShown] = useState(Keyboard.isVisible());
	useEffect(() => {
		const show = Keyboard.addListener("keyboardDidShow", () => setShown(true));
		const hide = Keyboard.addListener("keyboardDidHide", () => setShown(false));
		return () => {
			show.remove();
			hide.remove();
		};
	}, []);
	return shown;
}

/**
 * A document's actions on Android: Material's floating action button at the bottom right, in
 * the accent colour, which opens a speed dial of small buttons above it, each with its words
 * beside it: Comments and Table of contents, exactly as the header's buttons on iOS (the same
 * handlers, shown under the same rules). With one action the button is that action. A tap
 * outside, the back gesture, the button again or a choice closes the menu. It shows only while
 * the document is in front, with no list of choices over it, and the keyboard is down.
 */
export function DocumentActions({ comments, onContents, inFront }: DocumentActionsProps) {
	const [open, setOpen] = useState(false);
	const keyboardShown = useKeyboardShown();
	const reducedMotion = useReducedMotion();
	const actionSheetShown = useActionSheetShown();
	// The view this is drawn in starts at the window's top even with Android's opaque header: the
	// stack offsets the screen's content by the header's height (`HeaderHeightContext`, status bar
	// included), so the document starts there. The scrim starts there too: a scrim from the top
	// would dim the header's background but not its items, which draw above it.
	const headerHeight = useContext(HeaderHeightContext) ?? 0;
	const shown = inFront && !keyboardShown && !actionSheetShown;

	useEffect(() => {
		if (!shown) setOpen(false);
	}, [shown]);
	useEffect(() => {
		if (!open) return;
		const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
			setOpen(false);
			return true;
		});
		return () => subscription.remove();
	}, [open]);

	const actions: Action[] = [];
	if (comments) {
		actions.push({
			key: "comments",
			title: "Comments",
			label: commentsLabel(comments.open),
			icon: "message-square-text",
			run: comments.onPress,
		});
	}
	if (onContents) {
		actions.push({
			key: "contents",
			title: "Table of contents",
			label: "Table of contents",
			icon: "list",
			run: onContents,
		});
	}
	if (!shown || actions.length === 0) return null;

	const only = actions.length === 1 ? actions[0] : null;
	const choose = (action: Action) => {
		setOpen(false);
		action.run();
	};
	return (
		<>
			{/* The document dimmed behind the open menu; a tap on it closes the menu. It covers the
			    document only: the header and the tab bar stay as they are. */}
			{open ? (
				<Animated.View
					entering={FADE_IN}
					exiting={EXIT}
					style={[StyleSheet.absoluteFill, { top: headerHeight }]}
					className={SCRIM}
					testID="document-actions-dim"
				>
					<Pressable
						style={StyleSheet.absoluteFill}
						onPress={() => setOpen(false)}
						accessible={false}
						importantForAccessibility="no"
						testID="document-actions-scrim"
					/>
				</Animated.View>
			) : null}
			<View pointerEvents="box-none" className="absolute right-4 bottom-4 items-end">
				{open
					? actions.map((action) => (
							<Animated.View
								key={action.key}
								entering={reducedMotion ? FADE_IN : ENTER}
								exiting={EXIT}
								className="mr-2 mb-4"
							>
								<Pressable
									role="button"
									accessibilityLabel={action.label}
									onPress={() => choose(action)}
									className="flex-row items-center"
									testID={`document-action-${action.key}`}
								>
									<View
										className="mr-3 rounded-lg border border-border-subtle bg-surface-raised px-3 py-1.5"
										style={styles.raised}
									>
										<Text size="sm" weight="medium" tone="heading">
											{action.title}
										</Text>
									</View>
									<View
										className="h-10 w-10 items-center justify-center rounded-xl border border-border-subtle bg-surface-raised"
										style={styles.raised}
									>
										<Icon name={action.icon} size={20} className="text-text-heading" />
									</View>
								</Pressable>
							</Animated.View>
						))
					: null}
				<Pressable
					role="button"
					accessibilityLabel={only ? only.label : "Document actions"}
					aria-expanded={only ? undefined : open}
					onPress={() => (only ? choose(only) : setOpen(!open))}
					className="h-14 w-14 items-center justify-center rounded-2xl bg-surface-accent"
					style={styles.button}
					testID="document-actions"
				>
					<Icon name={only ? only.icon : open ? "x" : "menu"} size={24} className="text-n-25" />
				</Pressable>
			</View>
		</>
	);
}

/** Material's FAB elevation (level 3, 6 dp), and a lower one for the speed dial's items. */
const styles = StyleSheet.create({
	button: { elevation: 6 },
	raised: { elevation: 3 },
});
