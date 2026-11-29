import { z } from "zod";

/**
 * What a pairing link carries and what the pairing procedures answer, shared by the server,
 * the CLI and the clients so they cannot drift. Everything about the link's shape is behind
 * `buildPairUrl` and `readPairQuery`. The link carries a one-time code, never a token.
 */

/** The pairing page (`/pair?code=…`). Open in both auth modes. */
export const PAIR_PATH = "/pair";

const CODE_PARAM = "code";

/** A token as the procedures accept it: a compact JWS, never longer than 512 characters. */
export const tokenStringSchema = z.string().min(100).max(512);

/** A pairing link's one-time code: 128 random bits as 22 base64url characters. */
export const pairingCodeSchema = z.string().regex(/^[A-Za-z0-9_-]{22}$/);

/** A session's pair of tokens, as `redeemPairing` and `refreshSession` return them to the app. */
const tokensSchema = z.object({ authToken: tokenStringSchema, refreshToken: tokenStringSchema });

/** The pairing link for `origin` (`https://box.example.ts.net`): `<origin>/pair?code=…`. No token. */
export function buildPairUrl(origin: string, code: string): string {
	const url = new URL(PAIR_PATH, origin);
	url.searchParams.set(CODE_PARAM, code);
	return url.toString();
}

/** The fragment key that carries the server id in an address code: `<origin>/#mdxserve=<id>`. */
const ADDRESS_SERVER_ID_KEY = "mdxserve";

/**
 * An address code, for a server that needs no pairing (auth mode `none`): its origin and its
 * id, and nothing secret. The id sits in the fragment, which a browser never sends; the app
 * asks the origin for `getServerInfo` and adds the server only when the id matches.
 */
export function buildAddressUrl(input: { origin: string; serverId: string }): string {
	const params = new URLSearchParams({ [ADDRESS_SERVER_ID_KEY]: input.serverId });
	return `${new URL(input.origin).origin}/#${params.toString()}`;
}

/** The one-time code in a pairing page's query string (`location.search`), when it is one. */
export function readPairQuery(search: string): string | undefined {
	const parsed = pairingCodeSchema.safeParse(
		new URLSearchParams(search).get(CODE_PARAM) ?? undefined,
	);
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
