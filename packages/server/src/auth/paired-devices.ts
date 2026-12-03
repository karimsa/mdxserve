import {
	MAX_PAIRED_DEVICES,
	MAX_PENDING_PAIRINGS,
	PAIRING_WINDOW_SECONDS,
	REFRESH_RETRY_GRACE_SECONDS,
	REFRESH_TOKEN_SECONDS,
} from "./policy.js";

/**
 * One paired device or browser, or a pairing waiting to be redeemed: `state` is `pending` until
 * the pairing code is redeemed, then `active`, so a `pending` record is not yet a paired device.
 * Times are seconds since the epoch. It holds identifiers, times and the hash of a pairing code:
 * nothing in it can be used to make a token or to pair.
 */
/** Where a browser on this computer paired: what `mdxserve open` needs to open a document in it. */
export interface ThisComputer {
	/** The origin the browser paired at, e.g. `http://localhost:4242`; its cookie is for that origin only. */
	origin: string;
	/** From the `User-Agent`: the app `open -a` starts. Absent when not recognised. */
	browser?: BrowserKind;
}

/** The browsers `mdxserve open` knows how to start. */
export type BrowserKind = "chrome" | "safari" | "edge" | "firefox";

export interface PairedDevice {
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
	/** Present when the pairing was redeemed on this computer (S5). Set at redeem, never changed. */
	thisComputer?: ThisComputer;
}

export type PairedDeviceList = readonly PairedDevice[];

/** Drop pairings past their window and paired devices past their refresh token's expiry. */
export function prune(list: PairedDeviceList, now: number): PairedDevice[] {
	return list.filter((pairedDevice) =>
		pairedDevice.state === "pending"
			? pairedDevice.pairingExpiresAt > now
			: pairedDevice.refreshExpiresAt > now,
	);
}

export type AddPendingResult = { kind: "ok"; list: PairedDevice[] } | { kind: "too-many" };

/** Start a pairing: a pending record, a pairing not yet redeemed, that the code with hash `codeHash` redeems. */
export function addPending(
	list: PairedDeviceList,
	input: { id: string; label: string; codeHash: string; refreshJti: string; now: number },
): AddPendingResult {
	const live = prune(list, input.now);
	const pending = live.filter((pairedDevice) => pairedDevice.state === "pending").length;
	const active = live.length - pending;
	if (pending >= MAX_PENDING_PAIRINGS || active >= MAX_PAIRED_DEVICES) return { kind: "too-many" };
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

export type AddOpenResult =
	{ kind: "ok"; list: PairedDevice[]; pairedDevice: PairedDevice } | { kind: "too-many" };

/**
 * Auth mode `open`: pair a device in one step. It is active at once, with a 30 day refresh token
 * and no `codeHash`, unless `MAX_PAIRED_DEVICES` are already active.
 */
export function addOpen(
	list: PairedDeviceList,
	input: {
		id: string;
		label: string;
		from?: string;
		transport: "cookie" | "body";
		newJti: string;
		now: number;
		thisComputer?: ThisComputer;
	},
): AddOpenResult {
	const live = prune(list, input.now);
	const active = live.filter((pairedDevice) => pairedDevice.state === "active").length;
	if (active >= MAX_PAIRED_DEVICES) return { kind: "too-many" };
	const pairedDevice: PairedDevice = {
		id: input.id,
		label: input.label,
		state: "active",
		createdAt: input.now,
		pairingExpiresAt: input.now,
		redeemedAt: input.now,
		redeemedFrom: input.from,
		transport: input.transport,
		refreshJti: input.newJti,
		refreshExpiresAt: input.now + REFRESH_TOKEN_SECONDS,
		...(input.thisComputer ? { thisComputer: input.thisComputer } : {}),
	};
	return { kind: "ok", pairedDevice, list: [...live, pairedDevice] };
}

export type RedeemTransition =
	| { kind: "ok"; list: PairedDevice[]; pairedDevice: PairedDevice }
	| { kind: "used" }
	| { kind: "expired" };

/**
 * Redeem the pairing `id`, whose code the caller matched. The paired device becomes active with
 * `newJti` and a 30 day refresh token; a second redeem is `used`, one after the window `expired`.
 */
export function redeem(
	list: PairedDeviceList,
	input: {
		id: string;
		now: number;
		newJti: string;
		from?: string;
		transport: "cookie" | "body";
		label?: string;
		thisComputer?: ThisComputer;
	},
): RedeemTransition {
	const pairedDevice = list.find((candidate) => candidate.id === input.id);
	if (!pairedDevice || pairedDevice.state === "active") return { kind: "used" };
	if (pairedDevice.pairingExpiresAt <= input.now) return { kind: "expired" };
	const redeemed: PairedDevice = {
		...pairedDevice,
		state: "active",
		label: input.label ?? pairedDevice.label,
		redeemedAt: input.now,
		redeemedFrom: input.from,
		transport: input.transport,
		refreshJti: input.newJti,
		refreshExpiresAt: input.now + REFRESH_TOKEN_SECONDS,
		...(input.thisComputer ? { thisComputer: input.thisComputer } : {}),
	};
	return {
		kind: "ok",
		pairedDevice: redeemed,
		list: list.map((candidate) => (candidate.id === input.id ? redeemed : candidate)),
	};
}

export type RefreshTransition =
	| { kind: "ok"; list: PairedDevice[]; pairedDevice: PairedDevice }
	| { kind: "unauthorized" }
	/** A replaced refresh token came back, outside the grace, so the paired device ends (R5). */
	| { kind: "reused"; list: PairedDevice[] };

/**
 * Refresh the active paired device `id` with the refresh token id `jti`. The paired device gets `newJti`
 * and a new 30 day expiry; the id it replaced is accepted for a short grace (two tabs
 * refreshing at once). Any other replaced id (the caller verified the token's signature, so it
 * is one this server issued for the paired device) ends the paired device.
 */
export function refresh(
	list: PairedDeviceList,
	input: { id: string; jti: string; now: number; newJti: string },
): RefreshTransition {
	const pairedDevice = list.find((candidate) => candidate.id === input.id);
	if (
		!pairedDevice ||
		pairedDevice.state !== "active" ||
		pairedDevice.refreshExpiresAt <= input.now
	) {
		return { kind: "unauthorized" };
	}
	const replace = (next: PairedDevice): PairedDevice[] =>
		list.map((candidate) => (candidate.id === input.id ? next : candidate));
	if (pairedDevice.refreshJti === input.jti) {
		const next: PairedDevice = {
			...pairedDevice,
			previousRefreshJti: pairedDevice.refreshJti,
			rotatedAt: input.now,
			refreshJti: input.newJti,
			refreshExpiresAt: input.now + REFRESH_TOKEN_SECONDS,
			lastRefreshAt: input.now,
		};
		return { kind: "ok", pairedDevice: next, list: replace(next) };
	}
	const inGrace =
		pairedDevice.previousRefreshJti === input.jti &&
		(pairedDevice.rotatedAt ?? 0) + REFRESH_RETRY_GRACE_SECONDS > input.now;
	if (inGrace) {
		const next: PairedDevice = { ...pairedDevice, lastRefreshAt: input.now };
		return { kind: "ok", pairedDevice: next, list: replace(next) };
	}
	// A refresh token this server signed for this paired device that is not its current one was
	// replaced: whether one refresh ago or ten, it coming back means someone else has it.
	return { kind: "reused", list: list.filter((candidate) => candidate.id !== input.id) };
}

/** End the paired devices in `ids`; `ended` lists the ones that existed. */
export function end(
	list: PairedDeviceList,
	ids: ReadonlySet<string> | "all",
): { list: PairedDevice[]; ended: string[] } {
	const ended = list
		.filter((pairedDevice) => ids === "all" || ids.has(pairedDevice.id))
		.map((pairedDevice) => pairedDevice.id);
	const endedSet = new Set(ended);
	return { list: list.filter((pairedDevice) => !endedSet.has(pairedDevice.id)), ended };
}
