import { randomId as defaultRandomId, sign, verify, generateSigningKey } from "./jwt.js";
import type { SigningKey, TokenClaims } from "./jwt.js";
import { AUTH_TOKEN_SECONDS, PAIRING_WINDOW_SECONDS } from "./policy.js";
import { hashSecret, newPairingCode, sameHash } from "./secrets.js";
import * as transitions from "./paired-devices.js";
import type { PairedDevice, ThisComputer } from "./paired-devices.js";
import type { PairedDeviceStore } from "./paired-device-file.js";
import { cleanLabel } from "./label.js";
import { RateLimit } from "./rate-limit.js";
import {
	OPEN_REDEEMS_PER_WINDOW,
	OPEN_REDEEM_WINDOW_SECONDS,
	REFUSAL_LOG_SECONDS,
	MAX_TRACKED_ADDRESSES,
} from "./policy.js";
import type { AuthMode } from "@mdxserve/shared/auth-mode";

/** Who a request is, decided once per request by `AuthService.authenticate`. */
export type Caller =
	| { kind: "anonymous"; reason: "missing" | "invalid" | "expired" | "ended" }
	| {
			kind: "paired-device";
			pairedDeviceId: string;
			via: CredentialSource;
			/** When the auth token expires, in seconds since the epoch. */
			expiresAt: number;
			/** When the paired device itself ends (its refresh token's expiry). */
			pairedDeviceExpiresAt: number;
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
			pairedDeviceId: string;
			/** The one-time code of the pairing link; the server keeps only its hash. */
			code: string;
			expiresInSeconds: number;
	  }
	| { kind: "too-many"; message: string }
	| { kind: "wrong-mode"; message: string };

export type PairingStatus =
	| { state: "pending"; label: string }
	| { state: "paired"; label: string; redeemedFrom?: string }
	| { state: "expired" }
	| { state: "ended" }
	| { state: "wrong-mode"; message: string };

export type RedeemResult =
	| ({ kind: "ok"; pairedDeviceId: string } & IssuedTokens)
	| { kind: "invalid"; message: string }
	| { kind: "used"; message: string }
	| { kind: "expired"; message: string }
	/** A code sent to an `open` server, or none sent to a `code` server. */
	| { kind: "wrong-mode"; message: string }
	/** Auth mode `open`: too many codeless redeems from one address. */
	| { kind: "rate-limited"; message: string }
	/** The 32 devices a key may have are paired. */
	| { kind: "too-many"; message: string };

export type RefreshResult =
	({ kind: "ok" } & IssuedTokens) | { kind: "unauthorized"; message: string };

export type RotateResult = { kind: "ok"; keyId: string } | { kind: "unavailable"; message: string };

/** What `listSessions` shows of a paired device: identifiers and times only. */
export interface PairedDeviceSummary {
	id: string;
	label: string;
	state: "pending" | "active";
	createdAt: number;
	redeemedAt?: number;
	redeemedFrom?: string;
	lastRefreshAt?: number;
	refreshExpiresAt: number;
	/** Where it paired, when it paired on this computer. */
	thisComputer?: ThisComputer;
}

export interface AuthServiceOptions {
	/** `code`: pairing needs a pairing code. `open`: any device may pair. */
	mode: AuthMode;
	key: SigningKey;
	pairedDevices: PairedDeviceStore;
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
	/** Hears one line per refused codeless redeem, at most once a minute per address. */
	log?: (line: string) => void;
	/** Seconds since the epoch. */
	now?: () => number;
	randomId?: () => string;
	newCode?: () => string;
}

const USED_MESSAGE =
	"This code was already used. If that was not you, run `mdxserve devices unpair --all` on the computer.";
const EXPIRED_MESSAGE = "This code has expired. Run `mdxserve devices pair` again.";
const INVALID_MESSAGE =
	"This pairing code is not valid for this server. Run `mdxserve devices pair` on its computer.";
const TOO_MANY_MESSAGE =
	"Too many pairings are waiting or active; end some with `mdxserve devices unpair` first";
const TOO_MANY_OPEN_MESSAGE =
	"This server has 32 paired devices. At its computer, unpair some: mdxserve devices unpair";
const RATE_LIMITED_MESSAGE = "Too many pairings from this address; try again in a minute";
const NEEDS_CODE_MESSAGE = "This server pairs with a pairing code";
const NEEDS_NO_CODE_MESSAGE = "This server pairs without a pairing code";

/** What a refused refresh says. Both start with "This pairing has ended", which the web client matches. */
function unauthorizedMessage(mode: AuthMode): string {
	return mode === "open"
		? "This pairing has ended. Pair again from this device"
		: "This pairing has ended. Pair again at your computer: mdxserve devices pair";
}

/** What a refresh with no refresh token says. */
export function notPairedMessage(mode: AuthMode): string {
	return mode === "open"
		? "This browser is not paired. Pair again from this device"
		: "This browser is not paired. Pair again at your computer: mdxserve devices pair";
}
/** How many pairings that left the list `pairingStatus` still remembers. */
const RECENT_PAIRINGS_KEPT = 64;

function systemNow(): number {
	return Math.floor(Date.now() / 1000);
}

/**
 * The rules of both auth modes, `code` and `open`: who a token says a caller is, pairing, refresh and the list of
 * paired devices. Per-process state, created once by `openAuth` in `startServer`: the key, the
 * paired-device list (saved through `PairedDeviceStore` at every change) and the listeners.
 */
export class AuthService {
	readonly mode: AuthMode;
	private readonly log: (line: string) => void;
	private key: SigningKey;
	private pairedDevices: PairedDevice[];
	private readonly store: PairedDeviceStore;
	private readonly persistKey: AuthServiceOptions["persistKey"];
	private readonly now: () => number;
	private readonly newId: () => string;
	private readonly newCode: () => string;
	private readonly cliCredentialHash: string | undefined;
	private readonly rateLimit = new RateLimit(OPEN_REDEEMS_PER_WINDOW, OPEN_REDEEM_WINDOW_SECONDS);
	private readonly refusalLogged = new Map<string, number>();
	private readonly listeners = new Set<(pairedDeviceId: string) => void>();
	/** Pairings that left the list, so `pairingStatus` can say how. */
	private readonly departed = new Map<string, "expired" | "ended">();

	constructor(options: AuthServiceOptions) {
		this.mode = options.mode;
		this.log = options.log ?? (() => {});
		this.key = options.key;
		this.store = options.pairedDevices;
		this.persistKey = options.persistKey;
		this.now = options.now ?? systemNow;
		this.newId = options.randomId ?? defaultRandomId;
		this.newCode = options.newCode ?? newPairingCode;
		this.cliCredentialHash = options.cliCredentialHash;
		this.pairedDevices = transitions.prune(this.store.load(this.key.kid), this.now());
	}

	/** The id of the key tokens are signed with now. */
	keyId(): string {
		return this.key.kid;
	}

	/** How many devices are paired now. */
	activeCount(): number {
		this.prune();
		return this.pairedDevices.filter((pairedDevice) => pairedDevice.state === "active").length;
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
		const pairedDevice = this.activePairedDevice(claims.sid, now);
		if (!pairedDevice) return { kind: "anonymous", reason: "ended" };
		return {
			kind: "paired-device",
			pairedDeviceId: pairedDevice.id,
			via: credential.via,
			expiresAt: claims.exp,
			pairedDeviceExpiresAt: pairedDevice.refreshExpiresAt,
		};
	}

	/** Start a pairing: a pending record (a pairing not yet redeemed) and the one-time code of its link (P10, P11). */
	createPairing(label?: string): CreatePairingResult {
		if (this.mode === "open") return { kind: "wrong-mode", message: NEEDS_NO_CODE_MESSAGE };
		const now = this.now();
		const pairedDeviceId = this.newId();
		const code = this.newCode();
		const added = transitions.addPending(this.prunedList(now), {
			id: pairedDeviceId,
			label: cleanLabel(label) ?? "New device",
			codeHash: hashSecret(code),
			refreshJti: this.newId(),
			now,
		});
		if (added.kind === "too-many") return { kind: "too-many", message: TOO_MANY_MESSAGE };
		this.commit(added.list);
		return { kind: "ok", pairedDeviceId, code, expiresInSeconds: PAIRING_WINDOW_SECONDS };
	}

	/** Where the pairing `pairedDeviceId` stands, for the `mdxserve devices pair` that started it. */
	pairingStatus(pairedDeviceId: string): PairingStatus {
		if (this.mode === "open") return { state: "wrong-mode", message: NEEDS_NO_CODE_MESSAGE };
		this.prune();
		const pairedDevice = this.pairedDevices.find((candidate) => candidate.id === pairedDeviceId);
		if (pairedDevice?.state === "pending") return { state: "pending", label: pairedDevice.label };
		if (pairedDevice)
			return {
				state: "paired",
				label: pairedDevice.label,
				redeemedFrom: pairedDevice.redeemedFrom,
			};
		return { state: this.departed.get(pairedDeviceId) ?? "ended" };
	}

	/**
	 * Mode `code`: redeem a pairing code, once, within its window (P10, P11). Mode `open`: pair
	 * a device that sends no code, within the per-address rate limit. On success the paired device
	 * is active and gets tokens of its own; a code is never accepted again.
	 */
	async redeem(input: {
		code?: string;
		/** The device's own name (the app), or one made from the browser's `User-Agent`. */
		deviceName?: string;
		from?: string;
		transport: "cookie" | "body";
		/** Set when the caller is a browser on this computer (S5, S6); the adapter decides. */
		thisComputer?: ThisComputer;
	}): Promise<RedeemResult> {
		if (this.mode === "open") return this.redeemOpen(input);
		if (input.code === undefined) return { kind: "wrong-mode", message: NEEDS_CODE_MESSAGE };
		const now = this.now();
		const presented = hashSecret(input.code);
		// Every code hash is compared, in constant time, so the time taken says nothing about
		// which pairing came close.
		let match: PairedDevice | undefined;
		for (const pairedDevice of this.pairedDevices) {
			if (pairedDevice.codeHash !== undefined && sameHash(presented, pairedDevice.codeHash))
				match = pairedDevice;
		}
		if (!match) return { kind: "invalid", message: INVALID_MESSAGE };
		const transition = transitions.redeem(this.pairedDevices, {
			id: match.id,
			now,
			newJti: this.newId(),
			from: input.from?.slice(0, 64),
			transport: input.transport,
			label: match.label === "New device" ? cleanLabel(input.deviceName) : undefined,
			thisComputer: input.thisComputer,
		});
		if (transition.kind === "used") return { kind: "used", message: USED_MESSAGE };
		if (transition.kind === "expired") return { kind: "expired", message: EXPIRED_MESSAGE };
		this.commit(transitions.prune(transition.list, now));
		return {
			kind: "ok",
			pairedDeviceId: transition.pairedDevice.id,
			...(await this.issue(transition.pairedDevice, now)),
		};
	}

	private async redeemOpen(input: {
		code?: string;
		deviceName?: string;
		from?: string;
		transport: "cookie" | "body";
		thisComputer?: ThisComputer;
	}): Promise<RedeemResult> {
		if (input.code !== undefined) return { kind: "wrong-mode", message: NEEDS_NO_CODE_MESSAGE };
		const now = this.now();
		const address = input.from ?? "unknown";
		if (!this.rateLimit.take(address, now)) {
			this.logRefusal(address, "rate-limited", now);
			return { kind: "rate-limited", message: RATE_LIMITED_MESSAGE };
		}
		const added = transitions.addOpen(this.prunedList(now), {
			id: this.newId(),
			label: cleanLabel(input.deviceName) ?? "New device",
			from: input.from?.slice(0, 64),
			transport: input.transport,
			newJti: this.newId(),
			now,
			thisComputer: input.thisComputer,
		});
		if (added.kind === "too-many") {
			this.logRefusal(address, "too-many", now);
			return { kind: "too-many", message: TOO_MANY_OPEN_MESSAGE };
		}
		this.commit(added.list);
		return {
			kind: "ok",
			pairedDeviceId: added.pairedDevice.id,
			...(await this.issue(added.pairedDevice, now)),
		};
	}

	private logRefusal(address: string, why: "rate-limited" | "too-many", now: number): void {
		const last = this.refusalLogged.get(address);
		if (last !== undefined && now - last < REFUSAL_LOG_SECONDS) return;
		this.refusalLogged.delete(address);
		this.refusalLogged.set(address, now);
		if (this.refusalLogged.size > MAX_TRACKED_ADDRESSES) {
			const oldest = this.refusalLogged.keys().next().value;
			if (oldest !== undefined) this.refusalLogged.delete(oldest);
		}
		this.log(`mdxserve: refused a pairing from ${address} (${why})`);
	}

	/**
	 * New tokens for the holder of a paired device's refresh token (R1): a new auth token and a new
	 * 30 day refresh token, which replaces the one presented (R5).
	 */
	async refresh(refreshToken: string): Promise<RefreshResult> {
		const now = this.now();
		const verified = await verify(this.key, refreshToken, now);
		if (verified.kind !== "ok" || verified.claims.use !== "r") {
			return { kind: "unauthorized", message: unauthorizedMessage(this.mode) };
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
			return { kind: "unauthorized", message: unauthorizedMessage(this.mode) };
		}
		if (transition.kind === "unauthorized") {
			return { kind: "unauthorized", message: unauthorizedMessage(this.mode) };
		}
		this.commit(transition.list);
		return { kind: "ok", ...(await this.issue(transition.pairedDevice, now)) };
	}

	/** End one paired device (`endSession`, the browser's own "Unpair"). */
	end(pairedDeviceId: string): { ended: boolean } {
		return { ended: this.revoke(new Set([pairedDeviceId])).ended.length > 0 };
	}

	/** End the paired devices in `ids`, or every paired device. */
	revoke(ids: ReadonlySet<string> | "all"): { ended: string[] } {
		const result = transitions.end(this.pairedDevices, ids);
		if (result.ended.length === 0) return { ended: [] };
		this.commit(result.list);
		this.notifyEnded(result.ended);
		return { ended: result.ended };
	}

	/** Every pairing, pending or active, oldest first. */
	list(): PairedDeviceSummary[] {
		this.prune();
		return this.pairedDevices.map((pairedDevice) => ({
			id: pairedDevice.id,
			label: pairedDevice.label,
			state: pairedDevice.state,
			createdAt: pairedDevice.createdAt,
			redeemedAt: pairedDevice.redeemedAt,
			redeemedFrom: pairedDevice.redeemedFrom,
			lastRefreshAt: pairedDevice.lastRefreshAt,
			refreshExpiresAt: pairedDevice.refreshExpiresAt,
			thisComputer: pairedDevice.thisComputer,
		}));
	}

	/**
	 * Replace the key pair (K8). Every paired device ends and every paired-device list is deleted; the old
	 * key stays when the new one cannot be kept.
	 */
	async rotateKey(): Promise<RotateResult> {
		const next = generateSigningKey();
		const persisted = await this.persistKey(next);
		if (persisted.kind !== "ok") return persisted;
		const ended = this.pairedDevices.map((pairedDevice) => pairedDevice.id);
		this.store.remove(this.key.kid);
		this.key = next;
		this.pairedDevices = [];
		this.notifyEnded(ended);
		return { kind: "ok", keyId: next.kid };
	}

	/** Hear about every paired device that ends (unpair, rotation, a reused refresh token). */
	onPairedDeviceEnded(listener: (pairedDeviceId: string) => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	/** Drop expired pairings and paired devices; `startServer` calls it once a minute. */
	prune(): void {
		const list = this.prunedList(this.now());
		if (list.length !== this.pairedDevices.length) this.commit(list);
	}

	private prunedList(now: number): PairedDevice[] {
		const kept = transitions.prune(this.pairedDevices, now);
		if (kept.length === this.pairedDevices.length) return kept;
		const keptIds = new Set(kept.map((pairedDevice) => pairedDevice.id));
		for (const pairedDevice of this.pairedDevices) {
			if (!keptIds.has(pairedDevice.id) && pairedDevice.state === "pending")
				this.remember(pairedDevice.id, "expired");
		}
		return kept;
	}

	private activePairedDevice(id: string, now: number): PairedDevice | undefined {
		return this.pairedDevices.find(
			(pairedDevice) =>
				pairedDevice.id === id &&
				pairedDevice.state === "active" &&
				pairedDevice.refreshExpiresAt > now,
		);
	}

	private async issue(pairedDevice: PairedDevice, now: number): Promise<IssuedTokens> {
		const authExpiresAt = Math.min(now + AUTH_TOKEN_SECONDS, pairedDevice.refreshExpiresAt);
		return {
			authToken: await this.mint({ use: "a", sid: pairedDevice.id, iat: now, exp: authExpiresAt }),
			refreshToken: await this.mint({
				use: "r",
				sid: pairedDevice.id,
				jti: pairedDevice.refreshJti,
				iat: now,
				exp: pairedDevice.refreshExpiresAt,
			}),
			authTokenExpiresIn: authExpiresAt - now,
			refreshTokenExpiresIn: pairedDevice.refreshExpiresAt - now,
		};
	}

	private mint(claims: TokenClaims): Promise<string> {
		return sign(this.key, claims);
	}

	private commit(list: PairedDevice[]): void {
		this.store.save(this.key.kid, list);
		this.pairedDevices = list;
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
