import { createApiClient } from "@mdxserve/client/api";
import { redeemPairingResultSchema } from "@mdxserve/shared/pairing";
import type { ConfirmedCandidate } from "./candidate";
import type { TokenAnswer } from "./sessions";

export type PairResult =
	| { kind: "paired"; answer: TokenAnswer }
	/** Redeemed, but the answer names another server: its tokens, so the app can end it. */
	| { kind: "different"; answer: TokenAnswer }
	/** Not redeemed; `retry` when no answer came back, and the same code may still work. */
	| { kind: "failed"; message: string; retry: boolean };

/** The tRPC error code of a failed call, when the server answered one. */
export function trpcCode(error: unknown): string | undefined {
	const code = (error as { data?: { code?: unknown } } | null)?.data?.code;
	return typeof code === "string" ? code : undefined;
}

/** What the server's refusal of a code means, in words for the reader. */
function refusal(
	error: unknown,
	host: string,
	pairingCode: string | undefined,
): { message: string; retry: boolean } {
	const code = trpcCode(error);
	if (code === undefined && pairingCode === undefined) {
		return {
			message: `No answer from ${host} while pairing, so nothing was added. Try again; if this phone is in mdxserve devices list on the computer, remove it with mdxserve devices unpair first.`,
			retry: true,
		};
	}
	if (code === undefined) {
		// No answer: the code may or may not have been used. Trying again with it either pairs or
		// says it was used, and a used code left a paired device the reader can remove.
		return {
			message: `No answer from ${host} while pairing, so nothing was added. Try again; if it says the code was used, find this phone with mdxserve devices list on the computer, remove it with mdxserve devices unpair, and run mdxserve pair again.`,
			retry: true,
		};
	}
	return { message: refusalWords(code, error, pairingCode === undefined), retry: false };
}

function refusalWords(code: string, error: unknown, open: boolean): string {
	if (open && code === "TOO_MANY_REQUESTS") {
		// The device cap does not pass with time: the owner has to unpair a device.
		if (error instanceof Error && /paired devices/.test(error.message)) {
			return "This server has as many paired devices as it allows. On its computer, unpair one with mdxserve devices unpair, then try again.";
		}
		return "This server has had too many pairings lately. Wait a minute, then try again.";
	}
	switch (code) {
		case "CONFLICT":
			return "This code was already used. If that was not you, run mdxserve devices unpair --all on the computer.";
		case "PRECONDITION_FAILED":
			return "This code has expired. Run mdxserve pair again on the computer.";
		case "UNAUTHORIZED":
			return "This code is not valid for this server. Run mdxserve pair on its computer.";
		default:
			return `The server refused the pairing: ${error instanceof Error ? error.message : String(error)}`;
	}
}

/**
 * Redeem a pairing code at the origin the server was confirmed at, for tokens in the answer
 * (the app keeps them in the keychain, never cookies). The answer must name the server that
 * was confirmed.
 */
export async function redeemCode(
	check: ConfirmedCandidate,
	origin: string,
	code: string | undefined,
	deviceName: string | undefined,
	clientFor: (
		origin: string,
	) => Pick<ReturnType<typeof createApiClient>, "redeemPairing"> = createApiClient,
): Promise<PairResult> {
	try {
		const answer = redeemPairingResultSchema.parse(
			await clientFor(origin).redeemPairing.mutate({
				...(code === undefined ? {} : { code }),
				respondWith: "body",
				...(deviceName === undefined ? {} : { deviceName }),
			}),
		);
		if (answer.tokens === null) {
			return {
				kind: "failed",
				message: `${new URL(origin).host} gave no tokens for this phone.`,
				retry: false,
			};
		}
		const tokens = { ...answer, tokens: answer.tokens };
		if (answer.serverId !== check.info.id) return { kind: "different", answer: tokens };
		return { kind: "paired", answer: tokens };
	} catch (error) {
		return { kind: "failed", ...refusal(error, new URL(origin).host, code) };
	}
}
