import { pairingKindOf } from "@mdxserve/shared/auth-mode";
import type { ScannedCode } from "@mdxserve/shared/pairing";
import { checkCandidate, type ConfirmedCandidate } from "./candidate";
import type { Probe } from "./connection";
import type { PairResult } from "./pair-with";
import type { TokenAnswer } from "./sessions";
import type { AddResult } from "./ServersProvider";

/** A scanned code that names a server: a pairing code or an address code. */
export type ServerCode = Exclude<ScannedCode, { kind: "error" }>;

/**
 * What a scanned code leads to once its address was asked. Nothing is saved at this point: a
 * server is saved only after the phone reached it and, for a pairing code, redeemed the code.
 */
export type ScanCheck =
	/** A pairing code at a server that answered as itself: Pair redeems it. */
	| { kind: "pairable"; check: ConfirmedCandidate; origin: string; code: string }
	/** An address code of a server that needs no pairing: Add saves it. */
	| { kind: "addable"; check: ConfirmedCandidate }
	/** Nothing to add; `retry` when asking again may help (no answer), not for a refusal. */
	| { kind: "failed"; message: string; retry: boolean };

const LOOPBACK_MESSAGE =
	"This code only works on the computer itself: it names a local address the phone cannot reach. On the computer, publish the server with tailscale serve, or start it with --host, then run mdxserve pair again.";

/** Whether `origin` names the device it is opened on: on the phone, the phone itself. */
function isLoopbackOrigin(origin: string): boolean {
	const host = new URL(origin).hostname.toLowerCase().replace(/^\[|\]$/g, "");
	if (host === "localhost" || host.endsWith(".localhost")) return true;
	if (host === "::1" || host === "0.0.0.0" || host === "::") return true;
	const v4 = host.startsWith("::ffff:") ? host.slice("::ffff:".length) : host;
	return /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(v4);
}

/**
 * Ask the code's address who answers there (I1). A loopback address is refused before any
 * request; an address that does not answer saves nothing and may be tried again.
 */
export async function checkScan(scanned: ServerCode, probe: Probe): Promise<ScanCheck> {
	const { origin } = scanned;
	if (isLoopbackOrigin(origin)) return { kind: "failed", message: LOOPBACK_MESSAGE, retry: false };
	const host = new URL(origin).host;
	const check = await checkCandidate(
		{
			origins: [{ url: origin, source: "qr" }],
			expectedId: scanned.kind === "address" ? scanned.serverId : undefined,
		},
		probe,
	);
	if (check.kind === "different") {
		return {
			kind: "failed",
			message: `${host} answered as a different server than this code was made for.`,
			retry: false,
		};
	}
	if (check.kind === "unreachable") {
		const cause = check.causes[0]?.cause ?? "no answer";
		const onTailnet = new URL(origin).hostname.endsWith(".ts.net");
		const advice = onTailnet
			? " Turn on Tailscale on this phone, then try again."
			: " Check that the phone is on the same network as the computer, then try again.";
		return {
			kind: "failed",
			message: `No mdxserve server answered at ${host}: ${cause}.${advice}`,
			retry: true,
		};
	}
	if (scanned.kind === "pair") return { kind: "pairable", check, origin, code: scanned.code };
	if (pairingKindOf(check.info.auth) === "code") {
		return {
			kind: "failed",
			message: `${check.info.name} needs pairing. On its computer run mdxserve pair, and scan the code it shows.`,
			retry: false,
		};
	}
	return { kind: "addable", check };
}

/**
 * A server to pair with: the pairing code for auth mode `code`, none for `open`, where the
 * server pairs any phone that asks (`docs/designs/open-pairing.md`).
 */
export interface PairingTarget {
	check: ConfirmedCandidate;
	origin: string;
	code: string | undefined;
}

/** What finishing a pairing needs from the app: each is the real one in the scanner. */
export interface PairingSteps {
	redeem: (
		check: ConfirmedCandidate,
		origin: string,
		code: string | undefined,
	) => Promise<PairResult>;
	/**
	 * Keep the tokens in the keychain; throws when the keychain refuses. Resolves to an undo that
	 * puts back the session they replaced (a working earlier pairing), or forgets them.
	 */
	saveSession: (
		serverId: string,
		answer: TokenAnswer,
		origin: string,
	) => Promise<() => Promise<void>>;
	/** Save the server in the list, marked paired, once it is written; an error saved nothing. */
	addServer: (check: ConfirmedCandidate) => Promise<AddResult>;
	/** Tell the server to end the session these tokens belong to; throws when it cannot. */
	endRemotely: (origin: string, authToken: string) => Promise<void>;
}

export type PairingOutcome =
	{ kind: "paired"; name: string } | { kind: "failed"; message: string; retry: boolean };

/**
 * Redeem the code (none for auth mode `open`), keep the tokens, then save the server: the server is saved only after both
 * worked. When the code was redeemed but the phone cannot keep the pairing, the app ends it on
 * the server; when even that fails, the reader is told how to remove it there.
 */
export async function completePairing(
	pairable: PairingTarget,
	steps: PairingSteps,
): Promise<PairingOutcome> {
	const { check, origin, code } = pairable;
	const { name, id } = check.info;
	const result = await steps.redeem(check, origin, code);
	if (result.kind === "failed") {
		return { kind: "failed", message: result.message, retry: result.retry };
	}
	if (result.kind === "different") {
		const ended = await endQuietly(steps, origin, result.answer.tokens.authToken);
		return {
			kind: "failed",
			message: `${new URL(origin).host} answered as a different server.${ended ? "" : " " + leftOver("that server")}`,
			retry: false,
		};
	}
	const authToken = result.answer.tokens.authToken;
	let undoSave: () => Promise<void>;
	try {
		undoSave = await steps.saveSession(id, result.answer, origin);
	} catch {
		const ended = await endQuietly(steps, origin, authToken);
		return {
			kind: "failed",
			message: `This phone could not keep the pairing in its keychain, so nothing was added. ${ended ? "The pairing was ended on the server: run mdxserve pair again." : leftOver(name)}`,
			retry: false,
		};
	}
	const added = await steps.addServer(check);
	if (added.kind === "error") {
		// The list was not changed: put back the session it still points at, end only the new one.
		let putBack = true;
		try {
			await undoSave();
		} catch {
			putBack = false;
		}
		const ended = await endQuietly(steps, origin, authToken);
		const keychain = putBack
			? ""
			: ` This phone could not put back its earlier pairing with ${name}: pair again.`;
		return {
			kind: "failed",
			message: `${added.message}${keychain}${ended ? "" : " " + leftOver(name)}`,
			retry: false,
		};
	}
	return { kind: "paired", name };
}

async function endQuietly(
	steps: PairingSteps,
	origin: string,
	authToken: string,
): Promise<boolean> {
	try {
		await steps.endRemotely(origin, authToken);
		return true;
	} catch {
		return false;
	}
}

function leftOver(server: string): string {
	return `The pairing stays on ${server} as a paired device: on the computer, find it with mdxserve devices list and remove it with mdxserve devices unpair.`;
}
