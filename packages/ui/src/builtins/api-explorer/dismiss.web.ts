import { useEffect, useRef, type RefObject } from "react";

/**
 * Closes an open menu or card when the reader presses outside every element of `inside` (its
 * trigger and the popover; focus stays where they pressed) or presses Escape (focus goes back to the trigger).
 */
export function useDismiss(
	open: boolean,
	inside: ReadonlyArray<RefObject<unknown>>,
	onDismiss: (returnFocus: boolean) => void,
): void {
	const dismiss = useRef(onDismiss);
	dismiss.current = onDismiss;
	const within = useRef(inside);
	within.current = inside;

	useEffect(() => {
		if (!open) return;
		const onPointerDown = (event: PointerEvent) => {
			const pressedInside = within.current.some((ref) =>
				(ref.current as HTMLElement | null)?.contains(event.target as Node),
			);
			if (!pressedInside) dismiss.current(false);
		};
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key !== "Escape") return;
			event.stopPropagation();
			dismiss.current(true);
		};
		document.addEventListener("pointerdown", onPointerDown);
		document.addEventListener("keydown", onKeyDown);
		return () => {
			document.removeEventListener("pointerdown", onPointerDown);
			document.removeEventListener("keydown", onKeyDown);
		};
	}, [open]);
}
