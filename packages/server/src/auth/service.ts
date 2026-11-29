import { randomId as defaultRandomId, sign, verify, generateSigningKey } from "./jwt.js";
import type { SigningKey, TokenClaims } from "./jwt.js";
import {
	AUTH_TOKEN_SECONDS,
	CLI_TOKEN_SECONDS,
	REFRESH_SLIDES,
	REFRESH_TOKEN_SECONDS,
} from "./policy.js";
import { PAIRING_WINDOW_SECONDS } from "./policy.js";
import * as transitions from "./sessions.js";
import type { Session } from "./sessions.js";
import type { SessionStore } from "./session-file.js";
import { cleanLabel } from "./label.js";

/** Who a request is, decided once per request by `AuthService.authenticate`. */
export type Caller =
	/** Auth mode `none`: there is nothing to prove. */
	| { kind: "unrestricted" }
	| { kind: "anonymous"; reason: "missing" | "invalid" | "expired" | "ended" }
	| {
			kind: "session";
			sessionId: string;
			via: CredentialSource;
			/** When the auth token expires, in seconds since the epoch. */
			expiresAt: number;
			/** When the session itself ends (its refresh token's expiry). */
			sessionExpiresAt: number;
	  }
	/** A CLI verb on this machine, with a token it signed with the signing key. */
	| { kind: "cli" };

/** Where a request's token came from. */
type CredentialSource = "cookie" | "header" | "socket";

/** The token a request presented, read by the adapter; undefined when it presented none. */
export type Credential = { token: string; via: CredentialSource } | undefined;

/** A pair of tokens and how long each has left, in seconds. */
export interface IssuedTokens {
	authToken: string;
	refreshToken: string;
	authTokenExpiresIn: number;
	refreshTokenExpiresIn: number;
}

export type CreatePairingResult =
	| {
			kind: "ok";
			sessionId: string;
			authToken: string;
			refreshToken: string;
			expiresInSeconds: number;
	  }
	| { kind: "too-many"; message: string };

export type PairingStatus =
	| { state: "pending"; label: string }
	| { state: "paired"; label: string; redeemedFrom?: string }
	| { state: "expired" }
	| { state: "ended" };

export type RedeemResult =
	| ({ kind: "ok"; sessionId: string } & IssuedTokens)
	| { kind: "invalid"; message: string }
	| { kind: "used"; message: string }
	| { kind: "expired"; message: string };

export type RefreshResult =
	({ kind: "ok" } & IssuedTokens) | { kind: "unauthorized"; message: string };

export type RotateResult = { kind: "ok"; keyId: string } | { kind: "unavailable"; message: string };

/** What `listSessions` shows of a session: identifiers and times only. */
export interface SessionSummary {
	id: string;
	label: string;
	state: "pending" | "active";
	createdAt: number;
	redeemedAt?: number;
	redeemedFrom?: string;
	lastRefreshAt?: number;
	refreshExpiresAt: number;
}

export interface AuthServiceOptions {
	key: SigningKey;
	sessions: SessionStore;
	/**
	 * Keep `key` where the signing key is kept, replacing the old one in both stores. Called by
	 * `rotateKey` before the new key is used.
	 */
	persistKey: (
		key: SigningKey,
	) => Promise<{ kind: "ok" } | { kind: "unavailable"; message: string }>;
	/** Seconds since the epoch. */
	now?: () => number;
	randomId?: () => string;
	/** Sliding refresh; `REFRESH_SLIDES` unless a test says otherwise. */
	slides?: boolean;
}

const USED_MESSAGE =
	"This code was already used. If that was not you, run `mdxserve unpair --all` on the computer.";
const EXPIRED_MESSAGE = "This code has expired. Run `mdxserve pair` again.";
const INVALID_MESSAGE = "This pairing link is not valid for this server.";
const UNAUTHORIZED_MESSAGE = "This pairing has ended. Pair again at your computer: mdxserve pair";
const TOO_MANY_MESSAGE =
	"Too many pairings are waiting or active; end some with `mdxserve unpair` first";
/** How many pairings that left the list `pairingStatus` still remembers. */
const RECENT_PAIRINGS_KEPT = 64;

function systemNow(): number {
	return Math.floor(Date.now() / 1000);
}

/**
 * The rules of auth mode `jwt`: who a token says a caller is, pairing, refresh and the list of
 * paired devices. Per-process state, created once by `openAuth` in `startServer`: the key, the
 * session list (saved through `SessionStore` at every change) and the listeners.
 */
export class AuthService {
	private key: SigningKey;
	private sessions: Session[];
	private readonly store: SessionStore;
	private readonly persistKey: AuthServiceOptions["persistKey"];
	private readonly now: () => number;
	private readonly newId: () => string;
	private readonly slides: boolean;
	private readonly listeners = new Set<(sessionId: string) => void>();
	/** Pairings that left the list, so `pairingStatus` can say how. */
	private readonly departed = new Map<string, "expired" | "ended">();

	constructor(options: AuthServiceOptions) {
		this.key = options.key;
		this.store = options.sessions;
		this.persistKey = options.persistKey;
		this.now = options.now ?? systemNow;
		this.newId = options.randomId ?? defaultRandomId;
		this.slides = options.slides ?? REFRESH_SLIDES;
		this.sessions = transitions.prune(this.store.load(this.key.kid), this.now());
	}

	/** The id of the key tokens are signed with now. */
	keyId(): string {
		return this.key.kid;
	}

	/** How many devices are paired now. */
	activeCount(): number {
		this.prune();
		return this.sessions.filter((session) => session.state === "active").length;
	}

	/**
	 * Who `credential` says the caller is. A CLI token counts only on a same-machine connection
	 * and from the `Authorization` header; a pairing link's tokens and refresh tokens never
	 * authenticate a request.
	 */
	async authenticate(
		credential: Credential,
		connection: { sameMachine: boolean },
	): Promise<Caller> {
		if (!credential) return { kind: "anonymous", reason: "missing" };
		const now = this.now();
		const verified = await verify(this.key, credential.token, now);
		if (verified.kind === "expired") return { kind: "anonymous", reason: "expired" };
		if (verified.kind === "invalid") return { kind: "anonymous", reason: "invalid" };
		const { claims } = verified;
		if (claims.use === "c") {
			const cliAllowed =
				credential.via === "header" &&
				connection.sameMachine &&
				claims.exp - claims.iat <= CLI_TOKEN_SECONDS;
			return cliAllowed ? { kind: "cli" } : { kind: "anonymous", reason: "invalid" };
		}
		if (claims.use !== "a" || claims.gen !== 1) return { kind: "anonymous", reason: "invalid" };
		const session = this.activeSession(claims.sid, now);
		if (!session) return { kind: "anonymous", reason: "ended" };
		return {
			kind: "session",
			sessionId: session.id,
			via: credential.via,
			expiresAt: claims.exp,
			sessionExpiresAt: session.refreshExpiresAt,
		};
	}

	/** Start a pairing: a pending session and the pair of tokens for its link (P3, P4). */
	async createPairing(label?: string): Promise<CreatePairingResult> {
		const now = this.now();
		const sessionId = this.newId();
		const refreshJti = this.newId();
		const added = transitions.addPending(this.prunedList(now), {
			id: sessionId,
			label: cleanLabel(label) ?? "New device",
			refreshJti,
			now,
		});
		if (added.kind === "too-many") return { kind: "too-many", message: TOO_MANY_MESSAGE };
		this.commit(added.list);
		return {
			kind: "ok",
			sessionId,
			authToken: await this.mint({
				use: "a",
				sid: sessionId,
				gen: 0,
				iat: now,
				exp: now + AUTH_TOKEN_SECONDS,
			}),
			refreshToken: await this.mint({
				use: "r",
				sid: sessionId,
				jti: refreshJti,
				gen: 0,
				iat: now,
				exp: now + REFRESH_TOKEN_SECONDS,
			}),
			expiresInSeconds: PAIRING_WINDOW_SECONDS,
		};
	}

	/** Where the pairing `sessionId` stands, for the `mdxserve pair` that started it. */
	pairingStatus(sessionId: string): PairingStatus {
		this.prune();
		const session = this.sessions.find((candidate) => candidate.id === sessionId);
		if (session?.state === "pending") return { state: "pending", label: session.label };
		if (session)
			return { state: "paired", label: session.label, redeemedFrom: session.redeemedFrom };
		return { state: this.departed.get(sessionId) ?? "ended" };
	}

	/**
	 * Redeem a pairing link's two tokens, once, within its window (P10, P11). On success the
	 * session is active and gets tokens of its own; the link's pair is never accepted again.
	 */
	async redeem(input: {
		authToken: string;
		refreshToken: string;
		/** The device's own name (the app), or one made from the browser's `User-Agent`. */
		deviceName?: string;
		from?: string;
		transport: "cookie" | "body";
	}): Promise<RedeemResult> {
		const now = this.now();
		const [auth, refreshed] = await Promise.all([
			verify(this.key, input.authToken, now),
			verify(this.key, input.refreshToken, now),
		]);
		if (auth.kind === "expired" || refreshed.kind === "expired") {
			return { kind: "expired", message: EXPIRED_MESSAGE };
		}
		if (auth.kind !== "ok" || refreshed.kind !== "ok")
			return { kind: "invalid", message: INVALID_MESSAGE };
		const authClaims = auth.claims;
		const refreshClaims = refreshed.claims;
		if (
			authClaims.use !== "a" ||
			refreshClaims.use !== "r" ||
			authClaims.gen !== 0 ||
			refreshClaims.gen !== 0 ||
			authClaims.sid !== refreshClaims.sid
		) {
			return { kind: "invalid", message: INVALID_MESSAGE };
		}
		const list = this.prunedList(now);
		const pending = list.find((session) => session.id === refreshClaims.sid);
		const transition = transitions.redeem(list, {
			id: refreshClaims.sid,
			presentedJti: refreshClaims.jti,
			issuedAt: refreshClaims.iat,
			now,
			newJti: this.newId(),
			from: input.from?.slice(0, 64),
			transport: input.transport,
			label: pending?.label === "New device" ? cleanLabel(input.deviceName) : undefined,
		});
		if (transition.kind === "used") return { kind: "used", message: USED_MESSAGE };
		if (transition.kind === "expired") return { kind: "expired", message: EXPIRED_MESSAGE };
		if (transition.kind === "invalid") return { kind: "invalid", message: INVALID_MESSAGE };
		this.commit(transition.list);
		const { session } = transition;
		return {
			kind: "ok",
			sessionId: session.id,
			...(await this.issue(session, now, undefined)),
		};
	}

	/** A new auth token for the holder of a session's refresh token (R1). */
	async refresh(refreshToken: string): Promise<RefreshResult> {
		const now = this.now();
		const verified = await verify(this.key, refreshToken, now);
		if (verified.kind !== "ok" || verified.claims.use !== "r" || verified.claims.gen !== 1) {
			return { kind: "unauthorized", message: UNAUTHORIZED_MESSAGE };
		}
		const { sid, jti } = verified.claims;
		const transition = transitions.refresh(this.prunedList(now), {
			id: sid,
			jti,
			now,
			slides: this.slides,
			newJti: this.newId(),
		});
		if (transition.kind === "reused") {
			this.commit(transition.list);
			this.notifyEnded([sid]);
			return { kind: "unauthorized", message: UNAUTHORIZED_MESSAGE };
		}
		if (transition.kind === "unauthorized")
			return { kind: "unauthorized", message: UNAUTHORIZED_MESSAGE };
		this.commit(transition.list);
		// A fixed refresh hands back the token it was given; a sliding one, the session's new one.
		const keep = !this.slides ? refreshToken : undefined;
		return { kind: "ok", ...(await this.issue(transition.session, now, keep)) };
	}

	/** End one session (`endSession`, the browser's own "Unpair"). */
	end(sessionId: string): { ended: boolean } {
		return { ended: this.revoke(new Set([sessionId])).ended.length > 0 };
	}

	/** End the sessions in `ids`, or every session. */
	revoke(ids: ReadonlySet<string> | "all"): { ended: string[] } {
		const result = transitions.end(this.sessions, ids);
		if (result.ended.length === 0) return { ended: [] };
		this.commit(result.list);
		this.notifyEnded(result.ended);
		return { ended: result.ended };
	}

	/** Every pairing, pending or active, oldest first. */
	list(): SessionSummary[] {
		this.prune();
		return this.sessions.map((session) => ({
			id: session.id,
			label: session.label,
			state: session.state,
			createdAt: session.createdAt,
			redeemedAt: session.redeemedAt,
			redeemedFrom: session.redeemedFrom,
			lastRefreshAt: session.lastRefreshAt,
			refreshExpiresAt: session.refreshExpiresAt,
		}));
	}

	/**
	 * Replace the key pair (K8). Every session ends and every session list is deleted; the old
	 * key stays when the new one cannot be kept.
	 */
	async rotateKey(): Promise<RotateResult> {
		const next = generateSigningKey();
		const persisted = await this.persistKey(next);
		if (persisted.kind !== "ok") return persisted;
		const ended = this.sessions.map((session) => session.id);
		this.key = next;
		this.store.removeAll();
		this.sessions = [];
		this.notifyEnded(ended);
		return { kind: "ok", keyId: next.kid };
	}

	/** Hear about every session that ends (unpair, rotation, a reused refresh token). */
	onSessionEnded(listener: (sessionId: string) => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	/** Drop expired pairings and sessions; `startServer` calls it once a minute. */
	prune(): void {
		const list = this.prunedList(this.now());
		if (list.length !== this.sessions.length) this.commit(list);
	}

	private prunedList(now: number): Session[] {
		const kept = transitions.prune(this.sessions, now);
		if (kept.length === this.sessions.length) return kept;
		const keptIds = new Set(kept.map((session) => session.id));
		for (const session of this.sessions) {
			if (!keptIds.has(session.id) && session.state === "pending")
				this.remember(session.id, "expired");
		}
		return kept;
	}

	private activeSession(id: string, now: number): Session | undefined {
		return this.sessions.find(
			(session) =>
				session.id === id && session.state === "active" && session.refreshExpiresAt > now,
		);
	}

	private async issue(
		session: Session,
		now: number,
		keepRefreshToken: string | undefined,
	): Promise<IssuedTokens> {
		const authExpiresAt = Math.min(now + AUTH_TOKEN_SECONDS, session.refreshExpiresAt);
		return {
			authToken: await this.mint({
				use: "a",
				sid: session.id,
				gen: 1,
				iat: now,
				exp: authExpiresAt,
			}),
			refreshToken:
				keepRefreshToken ??
				(await this.mint({
					use: "r",
					sid: session.id,
					jti: session.refreshJti,
					gen: 1,
					iat: now,
					exp: session.refreshExpiresAt,
				})),
			authTokenExpiresIn: authExpiresAt - now,
			refreshTokenExpiresIn: session.refreshExpiresAt - now,
		};
	}

	private mint(claims: TokenClaims): Promise<string> {
		return sign(this.key, claims);
	}

	private commit(list: Session[]): void {
		this.store.save(this.key.kid, list);
		this.sessions = list;
	}

	private remember(id: string, how: "expired" | "ended"): void {
		this.departed.set(id, how);
		if (this.departed.size > RECENT_PAIRINGS_KEPT) {
			const oldest = this.departed.keys().next().value;
			if (oldest !== undefined) this.departed.delete(oldest);
		}
	}

	private notifyEnded(ids: readonly string[]): void {
		for (const id of ids) {
			this.remember(id, "ended");
			for (const listener of this.listeners) listener(id);
		}
	}
}
