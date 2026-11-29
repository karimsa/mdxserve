import { createApiClient } from "@mdxserve/client/api";
import { redeemPairingResultSchema } from "@mdxserve/shared/pairing";
import type { ConfirmedCandidate } from "./candidate";
import type { TokenAnswer } from "./sessions";

export type PairResult =
	{ kind: "paired"; answer: TokenAnswer } | { kind: "failed"; message: string };

/** The tRPC error code of a failed call, when the server answered one. */
export function trpcCode(error: unknown): string | undefined {
	const code = (error as { data?: { code?: unknown } } | null)?.data?.code;
	return typeof code === "string" ? code : undefined;
}

/** What the server's refusal of a code means, in words for the reader. */
function refusal(error: unknown): string {
	const code = trpcCode(error);
	switch (code) {
		case "CONFLICT":
			return "This code was already used. If that was not you, run mdxserve unpair --all on the computer.";
		case "PRECONDITION_FAILED":
			return "This code has expired. Run mdxserve pair again on the computer.";
		case "UNAUTHORIZED":
			return "This code is not valid for this server. Run mdxserve pair on its computer.";
		default:
			return `The server could not be reached to pair: ${error instanceof Error ? error.message : String(error)}`;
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
	code: string,
	deviceName: string | undefined,
	clientFor: (
		origin: string,
	) => Pick<ReturnType<typeof createApiClient>, "redeemPairing"> = createApiClient,
): Promise<PairResult> {
	try {
		const answer = redeemPairingResultSchema.parse(
			await clientFor(origin).redeemPairing.mutate({
				code,
				respondWith: "body",
				...(deviceName === undefined ? {} : { deviceName }),
			}),
		);
		if (answer.serverId !== check.info.id || answer.tokens === null) {
			return { kind: "failed", message: `${new URL(origin).host} answered as a different server.` };
		}
		return { kind: "paired", answer: { ...answer, tokens: answer.tokens } };
	} catch (error) {
		return { kind: "failed", message: refusal(error) };
	}
}
