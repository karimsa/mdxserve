import {
	MAX_ACTIVE_SESSIONS,
	MAX_PENDING_PAIRINGS,
	PAIRING_WINDOW_SECONDS,
	REFRESH_RETRY_GRACE_SECONDS,
	REFRESH_TOKEN_SECONDS,
} from "./policy.js";

/**
 * One paired device or browser, or a pairing waiting to be redeemed. Times are seconds since
 * the epoch. It holds identifiers and times only: nothing in it can be used to make a token.
 */
export interface Session {
	id: string;
	label: string;
	state: "pending" | "active";
	createdAt: number;
	pairingExpiresAt: number;
	redeemedAt?: number;
	redeemedFrom?: string;
	transport?: "cookie" | "body";
	/** The one refresh token id that is valid now. */
	refreshJti: string;
	/** Sliding refresh only: the id `refreshJti` replaced, accepted for a short grace. */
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

/** Start a pairing: a pending session whose pair of tokens carries `refreshJti`. */
export function addPending(
	list: SessionList,
	input: { id: string; label: string; refreshJti: string; now: number },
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
				refreshJti: input.refreshJti,
				refreshExpiresAt: input.now + PAIRING_WINDOW_SECONDS,
			},
		],
	};
}

export type RedeemTransition =
	| { kind: "ok"; list: Session[]; session: Session }
	| { kind: "used" }
	| { kind: "expired" }
	| { kind: "invalid" };

/**
 * Redeem the pairing `id` with the refresh token id its pair carried. The session becomes
 * active with `newJti`, so the pair is never accepted again. A pairing that is gone (ended,
 * or pruned after its window) is `expired` once its window has passed, else `used`.
 */
export function redeem(
	list: SessionList,
	input: {
		id: string;
		presentedJti: string;
		issuedAt: number;
		now: number;
		newJti: string;
		from?: string;
		transport: "cookie" | "body";
		label?: string;
	},
): RedeemTransition {
	const session = list.find((candidate) => candidate.id === input.id);
	if (!session) {
		return input.now >= input.issuedAt + PAIRING_WINDOW_SECONDS
			? { kind: "expired" }
			: { kind: "used" };
	}
	if (session.state === "active") return { kind: "used" };
	if (session.refreshJti !== input.presentedJti) return { kind: "invalid" };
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
	/** Sliding refresh: a replaced refresh token came back after its grace, so the session ends. */
	| { kind: "reused"; list: Session[] };

/**
 * Refresh the active session `id` with the refresh token id `jti`. With a fixed refresh the
 * session keeps its refresh token and only `lastRefreshAt` changes. With a sliding refresh
 * the session gets `newJti` and a new expiry, and the replaced id is accepted for a grace.
 */
export function refresh(
	list: SessionList,
	input: { id: string; jti: string; now: number; slides: boolean; newJti: string },
): RefreshTransition {
	const session = list.find((candidate) => candidate.id === input.id);
	if (!session || session.state !== "active" || session.refreshExpiresAt <= input.now) {
		return { kind: "unauthorized" };
	}
	const replace = (next: Session): Session[] =>
		list.map((candidate) => (candidate.id === input.id ? next : candidate));
	if (session.refreshJti === input.jti) {
		const next: Session = input.slides
			? {
					...session,
					previousRefreshJti: session.refreshJti,
					rotatedAt: input.now,
					refreshJti: input.newJti,
					refreshExpiresAt: input.now + REFRESH_TOKEN_SECONDS,
					lastRefreshAt: input.now,
				}
			: { ...session, lastRefreshAt: input.now };
		return { kind: "ok", session: next, list: replace(next) };
	}
	if (input.slides && session.previousRefreshJti === input.jti) {
		if ((session.rotatedAt ?? 0) + REFRESH_RETRY_GRACE_SECONDS > input.now) {
			const next: Session = { ...session, lastRefreshAt: input.now };
			return { kind: "ok", session: next, list: replace(next) };
		}
		return { kind: "reused", list: list.filter((candidate) => candidate.id !== input.id) };
	}
	return { kind: "unauthorized" };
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
