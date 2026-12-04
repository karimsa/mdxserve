import { useEffect, useState, type ReactNode, type RefObject } from "react";
import { Modal, Pressable, useWindowDimensions, View } from "react-native";
import { useReducedMotion } from "../../primitives/motion";

export type PopoverPlacement = "below-start" | "below-end" | "above-end";

export interface PopoverProps {
	/** The element the popover opens from. */
	anchor: RefObject<unknown>;
	placement: PopoverPlacement;
	/** Set to the popover's own element, so a press inside it is not a press outside. */
	layer: RefObject<unknown>;
	/** App only: a tap outside the popover (the trigger included) or the system's dismiss closes it. */
	onDismiss?: () => void;
	children: ReactNode;
}

/** The space kept between a popover and its trigger, and between it and the window's edge. */
const GAP = 4;
const MARGIN = 8;

interface Box {
	x: number;
	y: number;
	width: number;
	height: number;
}

/** Something whose place in the window can be measured: a host view. */
interface Measurable {
	measureInWindow(callback: (x: number, y: number, width: number, height: number) => void): void;
}

/**
 * A card that opens from a trigger. In the app it is drawn in a modal layer above the document,
 * by the trigger and inside the window, so nothing in the explorer or the list draws over it or
 * clips it. A tap anywhere outside it, the trigger included, closes it, as a system popover does;
 * so does VoiceOver's escape gesture. It fades in and out, or just appears with Reduce Motion.
 * The web's (Popover.web.tsx) goes on the page body.
 */
export function Popover({ anchor, placement, layer, onDismiss, children }: PopoverProps) {
	const window = useWindowDimensions();
	const reduced = useReducedMotion();
	const [trigger, setTrigger] = useState<Box | null>(null);
	const [size, setSize] = useState<{ width: number; height: number } | null>(null);

	useEffect(() => {
		(anchor.current as Measurable | null)?.measureInWindow((x, y, width, height) =>
			setTrigger({ x, y, width, height }),
		);
	}, [anchor, window.width, window.height]);

	const close = () => onDismiss?.();
	let place: { left: number; top: number } | null = null;
	if (trigger && size) {
		const wanted = placement === "below-start" ? trigger.x : trigger.x + trigger.width - size.width;
		const left = Math.max(MARGIN, Math.min(wanted, window.width - size.width - MARGIN));
		const top =
			placement === "above-end" ? trigger.y - GAP - size.height : trigger.y + trigger.height + GAP;
		place = { left, top };
	}

	return (
		<Modal
			transparent
			visible
			animationType={reduced ? "none" : "fade"}
			supportedOrientations={["portrait", "landscape"]}
			onRequestClose={close}
		>
			<Pressable
				accessibilityRole="button"
				accessibilityLabel="Close"
				onPress={close}
				style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0 }}
			/>
			<View
				ref={layer as never}
				accessibilityViewIsModal
				onAccessibilityEscape={close}
				onLayout={(event) => {
					const { width, height } = event.nativeEvent.layout;
					setSize((previous) =>
						previous?.width === width && previous.height === height ? previous : { width, height },
					);
				}}
				style={{
					position: "absolute",
					left: place?.left ?? 0,
					top: place?.top ?? 0,
					maxWidth: window.width - 2 * MARGIN,
					opacity: place ? 1 : 0,
				}}
			>
				{children}
			</View>
		</Modal>
	);
}
