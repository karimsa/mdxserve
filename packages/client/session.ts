/**
 * A client's session with one server in auth mode `code` or `open`, DOM-free so both clients run it. Its
 * `fetch` sends every request with the session's credential; when the server answers 401 it
 * refreshes once (one refresh shared by every request waiting on it) and retries once. When
 * the refresh is refused the session needs pairing again, and its subscribers hear about it.
 */

/** What a refresh came to: a new auth token, a refusal (pair again), or no answer. */
export type RefreshOutcome = "ok" | "unauthorized" | "unreachable";

type SessionState = "ok" | "needs-pairing";

export interface SessionTransport {
	/** The `Authorization` value to send, or undefined when the credential is a cookie. */
	authHeader(): Promise<string | undefined>;
	/** Ask the server for a new auth token. Never sent through the session's own `fetch`. */
	refresh(): Promise<RefreshOutcome>;
}

/** The `fetch` a tRPC link calls. */
type Fetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface Session {
	/** `fetch` with the credential, and the 401, refresh, retry path. */
	fetch: Fetch;
	/** Refresh now; concurrent callers share one request. */
	refresh(): Promise<RefreshOutcome>;
	state(): SessionState;
	/** Hear about state changes; returns the unsubscribe function. */
	subscribe(listener: (state: SessionState) => void): () => void;
}

const UNAUTHORIZED = 401;

/** The platform's `fetch`, looked up per call and called on `globalThis` (a bare `window.fetch` throws). */
const platformFetch: Fetch = (input, init) => globalThis.fetch(input, init);

export function createSession(
	transport: SessionTransport,
	baseFetch: Fetch = platformFetch,
): Session {
	let current: SessionState = "ok";
	let inFlight: Promise<RefreshOutcome> | undefined;
	const listeners = new Set<(state: SessionState) => void>();

	function setState(next: SessionState): void {
		if (next === current) return;
		current = next;
		for (const listener of [...listeners]) listener(next);
	}

	function refresh(): Promise<RefreshOutcome> {
		inFlight ??= transport
			.refresh()
			.catch((): RefreshOutcome => "unreachable")
			.then((outcome) => {
				inFlight = undefined;
				if (outcome === "ok") setState("ok");
				if (outcome === "unauthorized") setState("needs-pairing");
				return outcome;
			});
		return inFlight;
	}

	async function send(
		input: string | URL | Request,
		init: RequestInit | undefined,
	): Promise<Response> {
		const header = await transport.authHeader();
		if (header === undefined) return baseFetch(input, init);
		const headers = new Headers(init?.headers);
		headers.set("authorization", header);
		return baseFetch(input, { ...init, headers });
	}

	const sessionFetch: Fetch = async (input, init) => {
		const response = await send(input, init);
		if (response.status !== UNAUTHORIZED) return response;
		const outcome = await refresh();
		return outcome === "ok" ? send(input, init) : response;
	};

	return {
		fetch: sessionFetch,
		refresh,
		state: () => current,
		subscribe(listener) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
	};
}
