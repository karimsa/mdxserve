import { useSyncExternalStore } from "react";
import { Uniwind } from "uniwind";

export type Theme = "light" | "dark";

/** The one value the site keeps in the browser for its own chrome (the privacy policy says so). */
const STORAGE_KEY = "mdxserve-site-theme";

/** `index.html` sets `data-theme` on <html> before the first paint. */
function readTheme(): Theme {
	return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

function subscribe(onChange: () => void): () => void {
	const observer = new MutationObserver(onChange);
	observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
	return () => observer.disconnect();
}

/** The page's theme, kept live: a component that shows one image per theme re-renders on a toggle. */
export function useTheme(): Theme {
	return useSyncExternalStore(subscribe, readTheme, () => "light");
}

/** Hands the theme `index.html` chose to Uniwind, which keys the reader's own components on it. */
export function startTheme(): void {
	Uniwind.setTheme(readTheme());
}

export function setTheme(theme: Theme): void {
	document.documentElement.dataset.theme = theme;
	Uniwind.setTheme(theme);
	try {
		localStorage.setItem(STORAGE_KEY, theme);
	} catch {
		// Storage can be disabled; the choice then lasts for this page view only.
	}
}
