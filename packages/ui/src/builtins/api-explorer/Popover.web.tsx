import { useLayoutEffect, useState, type CSSProperties } from "react";
import { useExplorer } from "./context";
import type { PopoverProps } from "./Popover";

/** The space kept between a popover and its trigger, and between it and the window's edge. */
const GAP = 4;
const MARGIN = 8;

/**
 * A menu or card that opens from a trigger, on the page body (through the client's `portal`):
 * nothing in the explorer (its
 * descriptions, code, scrollers, `overflow: hidden` frames or react-native-web's stacking
 * contexts) can draw over it or clip it. It sits by the trigger, follows it as the page
 * scrolls, and stays inside the window.
 */
export function Popover({ anchor, placement, layer, children }: PopoverProps) {
	const { portal } = useExplorer();
	const [style, setStyle] = useState<CSSProperties>({
		position: "fixed",
		top: 0,
		left: 0,
		visibility: "hidden",
	});

	useLayoutEffect(() => {
		const place = () => {
			const trigger = anchor.current as HTMLElement | null;
			const box = layer.current as HTMLElement | null;
			if (!trigger || !box) return;
			const rect = trigger.getBoundingClientRect();
			const viewport = document.documentElement.clientWidth;
			const width = Math.min(box.offsetWidth, viewport - 2 * MARGIN);
			const wanted = placement === "below-start" ? rect.left : rect.right - width;
			const left = Math.max(MARGIN, Math.min(wanted, viewport - width - MARGIN));
			const top = placement === "above-end" ? rect.top - GAP - box.offsetHeight : rect.bottom + GAP;
			setStyle({ position: "fixed", top, left, maxWidth: viewport - 2 * MARGIN, zIndex: 50 });
		};
		place();
		window.addEventListener("scroll", place, true);
		window.addEventListener("resize", place);
		return () => {
			window.removeEventListener("scroll", place, true);
			window.removeEventListener("resize", place);
		};
	}, [anchor, layer, placement]);

	const box = (
		<div ref={layer as never} style={style} className="not-prose">
			{children}
		</div>
	);
	return portal ? portal(box) : box;
}
