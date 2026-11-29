import {
	MAX_ACTIVE_SESSIONS,
	MAX_PENDING_PAIRINGS,
	PAIRING_WINDOW_SECONDS,
	REFRESH_RETRY_GRACE_SECONDS,
	REFRESH_TOKEN_SECONDS,
} from "./policy.js";

/**
 * One paired device or browser, or a pairing waiting to be redeemed. Times are seconds since
 * the epoch. It holds identifiers, times and the hash of a pairing code: nothing in it can be
 * used to make a token or to pair.
 */
export interface Session {
	id: string;
	label: string;
	state: "pending" | "active";
	createdAt: number;
	pairingExpiresAt: number;
	/**
	 * The SHA-256 of the pairing code (`secrets.ts`). Kept after the code is redeemed, so a
	 * second use of the code is recognised as `used`.
	 */
	codeHash?: string;
	redeemedAt?: number;
	redeemedFrom?: string;
	transport?: "cookie" | "body";
	/** The one refresh token id that is valid now. */
	refreshJti: string;
	/** The id `refreshJti` replaced, accepted for `REFRESH_RETRY_GRACE_SECONDS`. */
	previousRefreshJti?: string;
	rotatedAt?: number;
	refreshExpiresAt: number;
	lastRefreshAt?: number;
}

export type SessionList = readonly Session[];

/** Drop pairings past their window and sessions past their refresh token's expiry. */
export function prune(list: SessionList, now: number): Session[] {
	return list.filter((session) =>
		session.state === "pending" ? session.pairingExpiresAt > now : session.refreshExpiresAt > now,
	);
}

export type AddPendingResult = { kind: "ok"; list: Session[] } | { kind: "too-many" };

/** Start a pairing: a pending session that the code with hash `codeHash` redeems. */
export function addPending(
	list: SessionList,
	input: { id: string; label: string; codeHash: string; refreshJti: string; now: number },
): AddPendingResult {
	const live = prune(list, input.now);
	const pending = live.filter((session) => session.state === "pending").length;
	const active = live.length - pending;
	if (pending >= MAX_PENDING_PAIRINGS || active >= MAX_ACTIVE_SESSIONS) return { kind: "too-many" };
	return {
		kind: "ok",
		list: [
			...live,
			{
				id: input.id,
				label: input.label,
				state: "pending",
				createdAt: input.now,
				pairingExpiresAt: input.now + PAIRING_WINDOW_SECONDS,
				codeHash: input.codeHash,
				refreshJti: input.refreshJti,
				refreshExpiresAt: input.now + PAIRING_WINDOW_SECONDS,
			},
		],
	};
}

export type RedeemTransition =
	{ kind: "ok"; list: Session[]; session: Session } | { kind: "used" } | { kind: "expired" };

/**
 * Redeem the pairing `id`, whose code the caller matched. The session becomes active with
 * `newJti` and a 30 day refresh token; a second redeem is `used`, one after the window `expired`.
 */
export function redeem(
	list: SessionList,
	input: {
		id: string;
		now: number;
		newJti: string;
		from?: string;
		transport: "cookie" | "body";
		label?: string;
	},
): RedeemTransition {
	const session = list.find((candidate) => candidate.id === input.id);
	if (!session || session.state === "active") return { kind: "used" };
	if (session.pairingExpiresAt <= input.now) return { kind: "expired" };
	const redeemed: Session = {
		...session,
		state: "active",
		label: input.label ?? session.label,
		redeemedAt: input.now,
		redeemedFrom: input.from,
		transport: input.transport,
		refreshJti: input.newJti,
		refreshExpiresAt: input.now + REFRESH_TOKEN_SECONDS,
	};
	return {
		kind: "ok",
		session: redeemed,
		list: list.map((candidate) => (candidate.id === input.id ? redeemed : candidate)),
	};
}

export type RefreshTransition =
	| { kind: "ok"; list: Session[]; session: Session }
	| { kind: "unauthorized" }
	/** A replaced refresh token came back, outside the grace, so the session ends (R5). */
	| { kind: "reused"; list: Session[] };

/**
 * Refresh the active session `id` with the refresh token id `jti`. The session gets `newJti`
 * and a new 30 day expiry; the id it replaced is accepted for a short grace (two tabs
 * refreshing at once). Any other replaced id (the caller verified the token's signature, so it
 * is one this server issued for the session) ends the session.
 */
export function refresh(
	list: SessionList,
	input: { id: string; jti: string; now: number; newJti: string },
): RefreshTransition {
	const session = list.find((candidate) => candidate.id === input.id);
	if (!session || session.state !== "active" || session.refreshExpiresAt <= input.now) {
		return { kind: "unauthorized" };
	}
	const replace = (next: Session): Session[] =>
		list.map((candidate) => (candidate.id === input.id ? next : candidate));
	if (session.refreshJti === input.jti) {
		const next: Session = {
			...session,
			previousRefreshJti: session.refreshJti,
			rotatedAt: input.now,
			refreshJti: input.newJti,
			refreshExpiresAt: input.now + REFRESH_TOKEN_SECONDS,
			lastRefreshAt: input.now,
		};
		return { kind: "ok", session: next, list: replace(next) };
	}
	const inGrace =
		session.previousRefreshJti === input.jti &&
		(session.rotatedAt ?? 0) + REFRESH_RETRY_GRACE_SECONDS > input.now;
	if (inGrace) {
		const next: Session = { ...session, lastRefreshAt: input.now };
		return { kind: "ok", session: next, list: replace(next) };
	}
	// A refresh token this server signed for this session that is not its current one was
	// replaced: whether one refresh ago or ten, it coming back means someone else has it.
	return { kind: "reused", list: list.filter((candidate) => candidate.id !== input.id) };
}

/** End the sessions in `ids`; `ended` lists the ones that existed. */
export function end(
	list: SessionList,
	ids: ReadonlySet<string> | "all",
): { list: Session[]; ended: string[] } {
	const ended = list
		.filter((session) => ids === "all" || ids.has(session.id))
		.map((session) => session.id);
	const endedSet = new Set(ended);
	return { list: list.filter((session) => !endedSet.has(session.id)), ended };
}
