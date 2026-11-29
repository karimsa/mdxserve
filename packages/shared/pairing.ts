import { z } from "zod";

/**
 * What a pairing link carries and what the pairing procedures answer, shared by the server,
 * the CLI and the clients so they cannot drift. Everything about the link's shape is behind
 * `buildPairUrl` and `readPairQuery`, so carrying something else in it is a change here.
 */

/** The web client's pairing page. Open in both auth modes. */
export const PAIR_PATH = "/pair";

const AUTH_TOKEN_PARAM = "auth_token";
const REFRESH_TOKEN_PARAM = "refresh_token";

/** A token as the procedures accept it: a compact JWS, never longer than 512 characters. */
export const tokenStringSchema = z.string().min(100).max(512);

/** The pair of tokens a pairing link carries, or a session holds. */
const tokensSchema = z.object({
	authToken: tokenStringSchema,
	refreshToken: tokenStringSchema,
});
export type PairTokens = z.infer<typeof tokensSchema>;

/** The pairing link for `origin` (`https://box.example.ts.net`): `<origin>/pair?auth_token=…&refresh_token=…`. */
export function buildPairUrl(origin: string, tokens: PairTokens): string {
	const url = new URL(PAIR_PATH, origin);
	url.searchParams.set(AUTH_TOKEN_PARAM, tokens.authToken);
	url.searchParams.set(REFRESH_TOKEN_PARAM, tokens.refreshToken);
	return url.toString();
}

/** The two tokens in a pairing page's query string (`location.search`), when both are there. */
export function readPairQuery(search: string): PairTokens | undefined {
	const params = new URLSearchParams(search);
	const parsed = tokensSchema.safeParse({
		authToken: params.get(AUTH_TOKEN_PARAM) ?? undefined,
		refreshToken: params.get(REFRESH_TOKEN_PARAM) ?? undefined,
	});
	return parsed.success ? parsed.data : undefined;
}

/** How long each of a session's tokens has left, in seconds, so a wrong client clock does not matter. */
const sessionTimesSchema = z.object({
	authTokenExpiresIn: z.number().int().positive(),
	refreshTokenExpiresIn: z.number().int().nonnegative(),
});

/** `redeemPairing`'s answer. `tokens` is null when they were set as cookies. */
export const redeemPairingResultSchema = sessionTimesSchema.extend({
	serverId: z.uuid(),
	serverName: z.string().min(1),
	tokens: tokensSchema.nullable(),
});

/** `refreshSession`'s answer. `tokens` is null when the refresh token came from a cookie. */
export const refreshSessionResultSchema = sessionTimesSchema.extend({
	tokens: tokensSchema.nullable(),
});
