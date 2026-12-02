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

/** A paired device's pair of tokens, as `redeemPairing` and `refreshSession` return them to the app. */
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

/** How long each of a paired device's tokens has left, in seconds, so a wrong client clock does not matter. */
const pairedDeviceTimesSchema = z.object({
	authTokenExpiresIn: z.number().int().positive(),
	refreshTokenExpiresIn: z.number().int().nonnegative(),
});

/** `redeemPairing`'s answer. `tokens` is null when they were set as cookies. */
export const redeemPairingResultSchema = pairedDeviceTimesSchema.extend({
	serverId: z.uuid(),
	serverName: z.string().min(1),
	tokens: tokensSchema.nullable(),
});

/** `refreshSession`'s answer. `tokens` is null when the refresh token came from a cookie. */
export const refreshSessionResultSchema = pairedDeviceTimesSchema.extend({
	tokens: tokensSchema.nullable(),
});

/** A scanned code longer than this is not one `mdxserve pair` printed. */
const SCANNED_MAX = 1024;

export type ScannedCode =
	/** A pairing link: redeem `code` at `origin`. */
	| { kind: "pair"; origin: string; code: string }
	/** An address code (`mdxserve pair` with `--auth none`), or a plain address. */
	| { kind: "address"; origin: string; serverId: string | undefined }
	| { kind: "error"; message: string };

const NOT_OURS = "That code is not one mdxserve prints.";
const SERVER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Read a scanned code: an `http://` or `https://` URL with no user name or password, at most
 * 1024 characters. `/pair?code=…` is a pairing link; `/#mdxserve=<id>` (or any other path) an
 * address, of which only the origin is kept.
 */
export function parseScannedCode(text: string): ScannedCode {
	if (text.length > SCANNED_MAX || !URL.canParse(text)) return { kind: "error", message: NOT_OURS };
	const url = new URL(text);
	if (url.protocol !== "https:" && url.protocol !== "http:")
		return { kind: "error", message: NOT_OURS };
	if (url.username !== "" || url.password !== "" || url.hostname === "") {
		return { kind: "error", message: NOT_OURS };
	}
	if (url.pathname === PAIR_PATH && url.search !== "") {
		const code = readPairQuery(url.search);
		return code === undefined
			? { kind: "error", message: NOT_OURS }
			: { kind: "pair", origin: url.origin, code };
	}
	const serverId = new URLSearchParams(url.hash.slice(1)).get(ADDRESS_SERVER_ID_KEY);
	if (serverId !== null && !SERVER_ID.test(serverId)) return { kind: "error", message: NOT_OURS };
	return { kind: "address", origin: url.origin, serverId: serverId ?? undefined };
}

/**
 * The app's pairing link: `mdxserve://pair?origin=<origin>&code=<code>`. A custom-scheme link
 * has no host of its own, so the server's origin is a parameter. The web pairing page builds it
 * from its own `location.origin` ("Open in app"), and the app reads it with `parseAppLink`.
 */
export function buildAppPairUrl(origin: string, code: string): string {
	const params = new URLSearchParams({ origin: new URL(origin).origin, code });
	return `${APP_SCHEME}//${APP_PAIR_ACTION}?${params.toString()}`;
}

const APP_SCHEME = "mdxserve:";
const APP_PAIR_ACTION = "pair";
const NOT_A_PAIRING_LINK = "That link is not one mdxserve makes.";

export type AppLink =
	{ kind: "pair"; origin: string; code: string } | { kind: "error"; message: string };

/**
 * Read an `mdxserve://pair` link, which any web page or app can open: only the shape
 * `buildAppPairUrl` makes, with an `http`/`https` origin and nothing more (no path, user name,
 * password or fragment, in the link or its origin), a complete code, and no other parameter. It
 * says nothing about whether the origin can be reached or trusted: the app checks that.
 */
export function parseAppLink(text: string): AppLink {
	const refused = { kind: "error", message: NOT_A_PAIRING_LINK } as const;
	if (text.length > SCANNED_MAX || !URL.canParse(text)) return refused;
	const url = new URL(text);
	if (url.protocol !== APP_SCHEME || url.hostname !== APP_PAIR_ACTION) return refused;
	if (url.username !== "" || url.password !== "" || url.port !== "" || url.hash !== "") {
		return refused;
	}
	if (url.pathname !== "" && url.pathname !== "/") return refused;
	const keys = [...url.searchParams.keys()].sort();
	if (keys.join("&") !== "code&origin") return refused;
	const origin = url.searchParams.get("origin") ?? "";
	const code = pairingCodeSchema.safeParse(url.searchParams.get("code"));
	if (!code.success || !URL.canParse(origin)) return refused;
	const server = new URL(origin);
	if (server.protocol !== "https:" && server.protocol !== "http:") return refused;
	if (server.origin !== origin && `${server.origin}/` !== origin) return refused;
	return { kind: "pair", origin: server.origin, code: code.data };
}
