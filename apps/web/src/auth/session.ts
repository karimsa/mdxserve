import { isTRPCClientError } from "@trpc/client";
import { createApiClient } from "@mdxserve/client/api";
import { createSession, type RefreshOutcome } from "@mdxserve/client/session";
import { SESSION_ENDED_KEY } from "./page";

/**
 * This page's session in auth mode jwt. The tokens are HttpOnly cookies, so the page only keeps
 * time: it refreshes at 80% of the auth token's life, and when it comes back into view with
 * under 5 minutes left. Every API request goes through `browserSession.fetch`, which refreshes
 * and retries once on a 401. When a refresh is refused the pairing is over, and the page
 * reloads into the "Pair again" page.
 */

/** When a tab coming back into view refreshes first. */
const VISIBLE_REFRESH_BELOW_MS = 5 * 60_000;

// Not the app's client: a refresh must never go through the session's own fetch.
const refreshClient = createApiClient("");
let authExpiresAt: number | undefined;
let sessionEndsAt: number | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
const endListeners = new Set<(endsAt: number | undefined) => void>();

function schedule(authSecondsLeft: number): void {
	clearTimeout(timer);
	authExpiresAt = Date.now() + authSecondsLeft * 1000;
	timer = setTimeout(() => void browserSession.refresh(), authSecondsLeft * 800);
}

function setSessionEnd(sessionSecondsLeft: number): void {
	sessionEndsAt = Date.now() + sessionSecondsLeft * 1000;
	for (const listener of [...endListeners]) listener(sessionEndsAt);
}

async function refresh(): Promise<RefreshOutcome> {
	try {
		const answer = await refreshClient.refreshSession.mutate({});
		schedule(answer.authTokenExpiresIn);
		setSessionEnd(answer.refreshTokenExpiresIn);
		return "ok";
	} catch (error) {
		return isTRPCClientError(error) && error.data?.code === "UNAUTHORIZED"
			? "unauthorized"
			: "unreachable";
	}
}

export const browserSession = createSession({ authHeader: async () => undefined, refresh });

/** Start keeping the session fresh, with what the shell said about it. Auth mode jwt only. */
export function startBrowserSession(shell: {
	authSecondsLeft: number | null;
	sessionSecondsLeft: number | null;
}): void {
	if (shell.authSecondsLeft === null) return;
	schedule(shell.authSecondsLeft);
	if (shell.sessionSecondsLeft !== null) setSessionEnd(shell.sessionSecondsLeft);
	document.addEventListener("visibilitychange", () => {
		if (document.visibilityState !== "visible" || authExpiresAt === undefined) return;
		if (authExpiresAt - Date.now() < VISIBLE_REFRESH_BELOW_MS) void browserSession.refresh();
	});
	browserSession.subscribe((state) => {
		if (state !== "needs-pairing") return;
		clearTimeout(timer);
		try {
			sessionStorage.setItem(SESSION_ENDED_KEY, "1");
		} catch {
			// No storage: the page says "not paired" instead of "Pair again".
		}
		location.reload();
	});
}

/** When this browser's pairing ends, once known; listeners hear each change. */
export function watchSessionEnd(listener: (endsAt: number | undefined) => void): () => void {
	listener(sessionEndsAt);
	endListeners.add(listener);
	return () => endListeners.delete(listener);
}
