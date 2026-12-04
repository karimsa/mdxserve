/** The element that has focus. The app has none to ask for (reveal.web.ts on the web). */
export function focusedElement(): unknown {
	return null;
}

/** Scrolls an element into view and focuses it. The app has no element ids (reveal.web.ts). */
export function revealElement(_id: string): void {}
