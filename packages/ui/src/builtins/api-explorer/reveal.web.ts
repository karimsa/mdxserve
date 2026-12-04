/** The element that has focus. */
export function focusedElement(): unknown {
	return document.activeElement;
}

/**
 * Scrolls the element with DOM id `id` to the top of the view and focuses it: smoothly, unless
 * the reader asks for reduced motion.
 */
export function revealElement(id: string): void {
	const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
	const element = document.getElementById(id);
	element?.scrollIntoView({ block: "start", behavior: reduced ? "auto" : "smooth" });
	element?.focus({ preventScroll: true });
}
