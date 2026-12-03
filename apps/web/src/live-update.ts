import { createLiveUpdates, type LiveUpdateClient } from "@mdxserve/client/live-update";
import { isAuthRoute, shellRouteKind } from "./auth/page";
import { browserSession } from "./auth/session";

/**
 * One connection per tab, kept on `window` like the query client in api.ts
 * so a Vite HMR re-execution of this module does not open a second socket.
 */
interface LiveUpdateWindow extends Window {
	__mdxserveLiveUpdates?: LiveUpdateClient;
}

function browserClient(): LiveUpdateClient {
	const liveUpdateWindow = window as LiveUpdateWindow;
	return (liveUpdateWindow.__mdxserveLiveUpdates ??= createLiveUpdates("", {
		onUnauthorized: () => browserSession.refresh(),
		isFocused: () => document.hasFocus() && document.visibilityState === "visible",
	}));
}

/** A client that never connects, for code that runs where there is no `window`. */
const offline: LiveUpdateClient = {
	joinDocument() {},
	leaveDocument() {},
	onDocChanged: () => () => {},
	onListingChanged: () => () => {},
	onRootsChanged: () => () => {},
	onOpenRequest: () => () => {},
	reportFocus() {},
	close() {},
};

// The pairing and "not paired" pages have no session to connect with.
const authPage = typeof window !== "undefined" && isAuthRoute({ kind: shellRouteKind() ?? "" });

export const liveUpdates: LiveUpdateClient =
	typeof window === "undefined" || authPage ? offline : browserClient();

/**
 * Tells the server this tab is the one the reader is looking at, so an open request goes to it
 * and not to another tab. Reported when the window gains focus or becomes visible.
 */
export function installFocusReporting(): void {
	window.addEventListener("focus", () => liveUpdates.reportFocus());
	document.addEventListener("visibilitychange", () => {
		if (document.visibilityState === "visible") liveUpdates.reportFocus();
	});
}
