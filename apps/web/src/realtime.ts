import { createRealtime, type RealtimeClient } from "@mdxserve/client/realtime";
import { isAuthRoute, shellRouteKind } from "./auth/page";
import { browserSession } from "./auth/session";

/**
 * One connection per tab, kept on `window` like the query client in api.ts
 * so a Vite HMR re-execution of this module does not open a second socket.
 */
interface RealtimeWindow extends Window {
	__mdxserveRealtime?: RealtimeClient;
}

function browserClient(): RealtimeClient {
	const realtimeWindow = window as RealtimeWindow;
	return (realtimeWindow.__mdxserveRealtime ??= createRealtime("", {
		onUnauthorized: () => browserSession.refresh(),
	}));
}

/** A client that never connects, for code that runs where there is no `window`. */
const offline: RealtimeClient = {
	joinDocument() {},
	leaveDocument() {},
	onDocChanged: () => () => {},
	onListingChanged: () => () => {},
	onRootsChanged: () => () => {},
	close() {},
};

// The pairing and "not paired" pages have no session to connect with.
const authPage = typeof window !== "undefined" && isAuthRoute({ kind: shellRouteKind() ?? "" });

export const realtime: RealtimeClient =
	typeof window === "undefined" || authPage ? offline : browserClient();
