import { randomId as defaultRandomId, sign, verify, generateSigningKey } from "./jwt.js";
import type { SigningKey, TokenClaims } from "./jwt.js";
import { AUTH_TOKEN_SECONDS, PAIRING_WINDOW_SECONDS } from "./policy.js";
import { hashSecret, newPairingCode, sameHash } from "./secrets.js";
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
	/** A CLI verb on this machine, with the credential the server wrote to `MDXSERVE_HOME`. */
	| { kind: "cli" };

/** Where a request's token came from. */
type CredentialSource = "cookie" | "header" | "socket";

/**
 * What a request presented, read by the adapter: a token, the CLI credential, or nothing.
 */
export type Credential =
	{ token: string; via: CredentialSource } | { cliCredential: string } | undefined;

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
			/** The one-time code of the pairing link; the server keeps only its hash. */
			code: string;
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
	/**
	 * The SHA-256 (`hashSecret`) of the CLI credential this server start wrote; absent, no
	 * caller is ever `cli`.
	 */
	cliCredentialHash?: string;
	/** Seconds since the epoch. */
	now?: () => number;
	randomId?: () => string;
	newCode?: () => string;
}

const USED_MESSAGE =
	"This code was already used. If that was not you, run `mdxserve unpair --all` on the computer.";
const EXPIRED_MESSAGE = "This code has expired. Run `mdxserve pair` again.";
const INVALID_MESSAGE =
	"This pairing code is not valid for this server. Run `mdxserve pair` on its computer.";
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
	private readonly newCode: () => string;
	private readonly cliCredentialHash: string | undefined;
	private readonly listeners = new Set<(sessionId: string) => void>();
	/** Pairings that left the list, so `pairingStatus` can say how. */
	private readonly departed = new Map<string, "expired" | "ended">();

	constructor(options: AuthServiceOptions) {
		this.key = options.key;
		this.store = options.sessions;
		this.persistKey = options.persistKey;
		this.now = options.now ?? systemNow;
		this.newId = options.randomId ?? defaultRandomId;
		this.newCode = options.newCode ?? newPairingCode;
		this.cliCredentialHash = options.cliCredentialHash;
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
	 * Who `credential` says the caller is. The CLI credential counts only on a same-machine
	 * connection; a refresh token never authenticates a request.
	 */
	async authenticate(
		credential: Credential,
		connection: { sameMachine: boolean },
	): Promise<Caller> {
		if (!credential) return { kind: "anonymous", reason: "missing" };
		if ("cliCredential" in credential) {
			const valid =
				connection.sameMachine &&
				this.cliCredentialHash !== undefined &&
				sameHash(hashSecret(credential.cliCredential), this.cliCredentialHash);
			return valid ? { kind: "cli" } : { kind: "anonymous", reason: "invalid" };
		}
		const now = this.now();
		const verified = await verify(this.key, credential.token, now);
		if (verified.kind === "expired") return { kind: "anonymous", reason: "expired" };
		if (verified.kind === "invalid") return { kind: "anonymous", reason: "invalid" };
		const { claims } = verified;
		if (claims.use !== "a") return { kind: "anonymous", reason: "invalid" };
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

	/** Start a pairing: a pending session and the one-time code of its link (P10, P11). */
	createPairing(label?: string): CreatePairingResult {
		const now = this.now();
		const sessionId = this.newId();
		const code = this.newCode();
		const added = transitions.addPending(this.prunedList(now), {
			id: sessionId,
			label: cleanLabel(label) ?? "New device",
			codeHash: hashSecret(code),
			refreshJti: this.newId(),
			now,
		});
		if (added.kind === "too-many") return { kind: "too-many", message: TOO_MANY_MESSAGE };
		this.commit(added.list);
		return { kind: "ok", sessionId, code, expiresInSeconds: PAIRING_WINDOW_SECONDS };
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
	 * Redeem a pairing code, once, within its window (P10, P11). On success the session is
	 * active and gets tokens of its own; the code is never accepted again.
	 */
	async redeem(input: {
		code: string;
		/** The device's own name (the app), or one made from the browser's `User-Agent`. */
		deviceName?: string;
		from?: string;
		transport: "cookie" | "body";
	}): Promise<RedeemResult> {
		const now = this.now();
		const presented = hashSecret(input.code);
		// Every code hash is compared, in constant time, so the time taken says nothing about
		// which pairing came close.
		let match: Session | undefined;
		for (const session of this.sessions) {
			if (session.codeHash !== undefined && sameHash(presented, session.codeHash)) match = session;
		}
		if (!match) return { kind: "invalid", message: INVALID_MESSAGE };
		const transition = transitions.redeem(this.sessions, {
			id: match.id,
			now,
			newJti: this.newId(),
			from: input.from?.slice(0, 64),
			transport: input.transport,
			label: match.label === "New device" ? cleanLabel(input.deviceName) : undefined,
		});
		if (transition.kind === "used") return { kind: "used", message: USED_MESSAGE };
		if (transition.kind === "expired") return { kind: "expired", message: EXPIRED_MESSAGE };
		this.commit(transitions.prune(transition.list, now));
		return {
			kind: "ok",
			sessionId: transition.session.id,
			...(await this.issue(transition.session, now)),
		};
	}

	/**
	 * New tokens for the holder of a session's refresh token (R1): a new auth token and a new
	 * 30 day refresh token, which replaces the one presented (R5).
	 */
	async refresh(refreshToken: string): Promise<RefreshResult> {
		const now = this.now();
		const verified = await verify(this.key, refreshToken, now);
		if (verified.kind !== "ok" || verified.claims.use !== "r") {
			return { kind: "unauthorized", message: UNAUTHORIZED_MESSAGE };
		}
		const { sid, jti } = verified.claims;
		const transition = transitions.refresh(this.prunedList(now), {
			id: sid,
			jti,
			now,
			newJti: this.newId(),
		});
		if (transition.kind === "reused") {
			this.commit(transition.list);
			this.notifyEnded([sid]);
			return { kind: "unauthorized", message: UNAUTHORIZED_MESSAGE };
		}
		if (transition.kind === "unauthorized") {
			return { kind: "unauthorized", message: UNAUTHORIZED_MESSAGE };
		}
		this.commit(transition.list);
		return { kind: "ok", ...(await this.issue(transition.session, now)) };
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

	private async issue(session: Session, now: number): Promise<IssuedTokens> {
		const authExpiresAt = Math.min(now + AUTH_TOKEN_SECONDS, session.refreshExpiresAt);
		return {
			authToken: await this.mint({ use: "a", sid: session.id, iat: now, exp: authExpiresAt }),
			refreshToken: await this.mint({
				use: "r",
				sid: session.id,
				jti: session.refreshJti,
				iat: now,
				exp: session.refreshExpiresAt,
			}),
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
