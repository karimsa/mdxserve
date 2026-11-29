import { createApiClient } from "@mdxserve/client/api";
import { createSession, type RefreshOutcome } from "@mdxserve/client/session";
import { refreshSessionResultSchema } from "@mdxserve/shared/pairing";
import { sessionStore, type PairedSession, type SessionStore } from "./session-store";
import type { KnownServer } from "./store";
import { trpcCode } from "./pair-with";

/** A token with less than this left is refreshed before it is sent. */
const REFRESH_BELOW_MS = 60_000;

type Fetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

/** The tokens and lifetimes `redeemPairing` and `refreshSession` answer the app with. */
export interface TokenAnswer {
	tokens: { authToken: string; refreshToken: string };
	authTokenExpiresIn: number;
	refreshTokenExpiresIn: number;
}

/** Ask `origin` for new tokens with `refreshToken`; undefined is "refused", throwing is "no answer". */
export type Refresher = (origin: string, refreshToken: string) => Promise<TokenAnswer | undefined>;

/** `refreshSession` on a plain client: never through a session's own `fetch`. */
const refreshOverHttp: Refresher = async (origin, refreshToken) => {
	try {
		const answer = refreshSessionResultSchema.parse(
			await createApiClient(origin).refreshSession.mutate({ refreshToken }),
		);
		if (!answer.tokens) throw new Error("no tokens in the answer");
		return { ...answer, tokens: answer.tokens };
	} catch (error) {
		if (trpcCode(error) === "UNAUTHORIZED") return undefined;
		throw error;
	}
};

/**
 * Whether `server`'s session may go to `origin` (A2): only to one of the server's saved
 * addresses, and never over plain HTTP when it was paired over HTTPS.
 * @internal Exported for its tests.
 */
export function mayCarrySession(
	server: KnownServer,
	origin: string,
	session: PairedSession,
): boolean {
	if (!server.addresses.some((address) => address.url === origin)) return false;
	return !(session.pairedOver === "https" && origin.startsWith("http:"));
}

/**
 * The app's sessions with its servers. Each request to a server in auth mode jwt carries
 * `Authorization: Bearer <auth token>`, refreshed first when under a minute is left; a 401 is
 * refreshed once and retried (`@mdxserve/client/session`). A refused refresh forgets the
 * session, and the server then needs pairing again; listeners hear about it.
 * @internal Exported for its tests.
 */
export function createServerSessions(
	store: SessionStore = sessionStore,
	refresher: Refresher = refreshOverHttp,
	now: () => number = Date.now,
) {
	const refreshing = new Map<string, Promise<RefreshOutcome>>();
	/** Rotated tokens the keychain refused to keep, kept here until a later write succeeds. */
	const unsaved = new Map<string, PairedSession>();

	/** The server's session: tokens not yet saved first (saving them again), then the keychain's. */
	async function read(serverId: string): Promise<PairedSession | null> {
		const pending = unsaved.get(serverId);
		if (pending === undefined) return store.get(serverId);
		try {
			await store.set(serverId, pending);
			unsaved.delete(serverId);
		} catch {
			// Still refused: keep using them from here.
		}
		return pending;
	}
	const listeners = new Set<(serverId: string) => void>();

	function toSession(answer: TokenAnswer, pairedOver: PairedSession["pairedOver"]): PairedSession {
		const at = now();
		return {
			authToken: answer.tokens.authToken,
			authExpiresAt: at + answer.authTokenExpiresIn * 1000,
			refreshToken: answer.tokens.refreshToken,
			refreshExpiresAt: at + answer.refreshTokenExpiresIn * 1000,
			pairedOver,
		};
	}

	async function forget(serverId: string): Promise<void> {
		unsaved.delete(serverId);
		await store.remove(serverId);
		for (const listener of [...listeners]) listener(serverId);
	}

	function refresh(server: KnownServer, origin: string): Promise<RefreshOutcome> {
		let pending = refreshing.get(server.id);
		if (!pending) {
			pending = (async (): Promise<RefreshOutcome> => {
				const session = await read(server.id);
				if (!session || !mayCarrySession(server, origin, session)) return "unauthorized";
				let answer: TokenAnswer | undefined;
				try {
					answer = await refresher(origin, session.refreshToken);
				} catch {
					return "unreachable";
				}
				// A pairing made while this was out replaced the session: its result is not ours to
				// apply, and the new session's tokens are what the next request uses.
				const current = await read(server.id);
				if (current === null) return "unauthorized";
				if (current.refreshToken !== session.refreshToken) return "ok";
				if (!answer) {
					await forget(server.id);
					return "unauthorized";
				}
				// Saved before it is used: the refresh replaced the old refresh token on the server.
				const rotated = toSession(answer, session.pairedOver);
				try {
					await store.set(server.id, rotated);
				} catch {
					// The server already replaced the old refresh token: sending it again would end the
					// session. Keep the new tokens here and save them on the next read.
					unsaved.set(server.id, rotated);
				}
				return "ok";
			})().finally(() => refreshing.delete(server.id));
			refreshing.set(server.id, pending);
		}
		return pending;
	}

	/**
	 * The auth token for a request to `origin`, valid for at least `validForMs` more (a minute
	 * by default; more for a token kept for a while, as images keep theirs); undefined when
	 * there is none.
	 */
	async function token(
		server: KnownServer,
		origin: string,
		validForMs = REFRESH_BELOW_MS,
	): Promise<string | undefined> {
		let session = await read(server.id);
		if (!session || !mayCarrySession(server, origin, session)) return undefined;
		if (session.authExpiresAt - now() < validForMs) {
			if ((await refresh(server, origin)) !== "ok") return undefined;
			session = await read(server.id);
			// A pairing made meanwhile may have replaced the session with one this origin must not
			// carry (paired over HTTPS, asked for over HTTP): check it again.
			if (!session || !mayCarrySession(server, origin, session)) return undefined;
		}
		return session.authToken;
	}

	/**
	 * End the server's session: forget it here first, then tell the server with the token it had
	 * (best effort). Forgetting first means a slow answer can never delete a session saved by a
	 * pairing made while it was out.
	 */
	async function end(
		server: KnownServer,
		tellServer: (origin: string, authToken: string) => Promise<void>,
	): Promise<void> {
		const origin = server.addresses[0]?.url;
		const authToken = origin === undefined ? undefined : await token(server, origin);
		const current = await read(server.id);
		if (current !== null && (authToken === undefined || current.authToken === authToken)) {
			await forget(server.id);
		}
		if (origin === undefined || authToken === undefined) return;
		await tellServer(origin, authToken).catch(() => {});
	}

	return {
		token,
		refresh,
		end,
		/**
		 * Keep the tokens a pairing gave, for the server and the address it was paired at. Resolves
		 * to an undo that puts back the session this one replaced, or forgets it when there was none.
		 */
		async save(
			serverId: string,
			answer: TokenAnswer,
			origin: string,
		): Promise<() => Promise<void>> {
			const previous = await read(serverId);
			unsaved.delete(serverId);
			await store.set(serverId, toSession(answer, origin.startsWith("https:") ? "https" : "http"));
			return () => (previous === null ? forget(serverId) : store.set(serverId, previous));
		},
		/** Whether the app holds a session for the server. */
		has: async (serverId: string) => (await read(serverId)) !== null,
		/** Forget the server's session (the server was removed, or the pairing ended). */
		forget,
		/**
		 * `fetch` for requests to `origin` of `server`, carrying its session. The refresh it does
		 * on a 401 is the server's one refresh, shared with every other request waiting on it.
		 */
		fetchFor(server: KnownServer, origin: string): Fetch {
			return createSession({
				authHeader: async () => {
					const value = await token(server, origin);
					return value === undefined ? undefined : `Bearer ${value}`;
				},
				refresh: () => refresh(server, origin),
			}).fetch;
		},
		/** Hear about every server whose session ended; returns the unsubscribe function. */
		onEnded(listener: (serverId: string) => void): () => void {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
	};
}

/** The app's one set of sessions, kept in the keychain. */
export const serverSessions = createServerSessions();
