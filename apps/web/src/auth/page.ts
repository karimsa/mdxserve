/**
 * The two pages auth mode jwt adds to the shell's routes. Both carry no data, and neither
 * opens the live update socket.
 */
/** Set by a tab whose pairing ended, so the "not paired" page says "Pair again". */
export const SESSION_ENDED_KEY = "mdxserve:session-ended";

export type AuthRoute = { kind: "pair" } | { kind: "locked" };

/** Whether the shell's route is the pairing page or the "not paired" page. */
export function isAuthRoute(route: { kind: string }): route is AuthRoute {
	return route.kind === "pair" || route.kind === "locked";
}

/** The shell's route kind, read straight from the page before anything else runs. */
export function shellRouteKind(): string | undefined {
	const text = document.getElementById("__mdxserve_route")?.textContent;
	if (!text) return undefined;
	try {
		const parsed = JSON.parse(text) as { kind?: unknown };
		return typeof parsed.kind === "string" ? parsed.kind : undefined;
	} catch {
		return undefined;
	}
}
