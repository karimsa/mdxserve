import type http from "node:http";
import type { Credential, IssuedTokens } from "../auth/service.js";
import type { SessionCookies } from "../api/trpc.js";

/** Where the browser sends its refresh cookie: `refreshSession`, and nothing else. */
const REFRESH_COOKIE_PATH = "/__mdxserve/trpc/refreshSession";
const BEARER = /^Bearer ([A-Za-z0-9_.-]{1,1024})$/;
/** The CLI credential (`src/servers/cli-credentials.ts`): its own scheme, never a token. */
const CLI = /^MdxserveCli ([A-Za-z0-9_-]{1,128})$/;

/** The two cookie names of one server, so two servers on one host name keep their own. */
export interface CookieNames {
	auth: string;
	refresh: string;
}

/** `mdxserve_auth_<id8>` and `mdxserve_refresh_<id8>`: id8 is the server id's first 8 hex digits. */
export function cookieNames(serverId: string): CookieNames {
	const id8 = serverId.replaceAll("-", "").slice(0, 8).toLowerCase();
	return { auth: `mdxserve_auth_${id8}`, refresh: `mdxserve_refresh_${id8}` };
}

function readCookie(req: http.IncomingMessage, name: string): string | undefined {
	const header = req.headers.cookie;
	if (!header) return undefined;
	for (const part of header.split(";")) {
		const separator = part.indexOf("=");
		if (separator === -1) continue;
		if (part.slice(0, separator).trim() === name) return part.slice(separator + 1).trim();
	}
	return undefined;
}

/**
 * What a request presents: its `Authorization` header when it has one (a `Bearer` token, or
 * the `MdxserveCli` credential), else its auth cookie. A malformed header is a bad token, never
 * a reason to look at the cookie.
 */
export function readCredential(req: http.IncomingMessage, names: CookieNames): Credential {
	const header = req.headers.authorization;
	if (header !== undefined) {
		const cli = CLI.exec(header.trim());
		if (cli) return { cliCredential: cli[1] };
		const match = BEARER.exec(header.trim());
		return { token: match ? match[1] : "", via: "header" };
	}
	const cookie = readCookie(req, names.auth);
	return cookie ? { token: cookie, via: "cookie" } : undefined;
}

/** The auth cookie on a socket handshake request, or `auth.token` the app sends. */
export function readSocketCredential(
	req: http.IncomingMessage,
	handshakeToken: unknown,
	names: CookieNames,
): Credential {
	if (typeof handshakeToken === "string") return { token: handshakeToken, via: "socket" };
	const cookie = readCookie(req, names.auth);
	return cookie ? { token: cookie, via: "cookie" } : undefined;
}

/**
 * `Secure` is set when the browser reached the server over HTTPS: through a `tailscale serve`
 * host, or a proxy on this machine that says so with `X-Forwarded-Proto: https`.
 */
export function isHttpsRequest(
	req: http.IncomingMessage,
	options: { sameMachine: boolean; tailnetHosts: ReadonlySet<string> },
): boolean {
	const host = req.headers.host?.toLowerCase();
	if (host !== undefined && options.tailnetHosts.has(host)) return true;
	return options.sameMachine && req.headers["x-forwarded-proto"] === "https";
}

function cookieLine(name: string, value: string, attributes: string[]): string {
	return [`${name}=${value}`, ...attributes].join("; ");
}

/** Read and write one request's session cookies. */
export function sessionCookies(
	req: http.IncomingMessage,
	res: http.ServerResponse,
	options: { names: CookieNames; secure: boolean },
): SessionCookies {
	const { names } = options;
	const secure = options.secure ? ["Secure"] : [];
	const authAttributes = (maxAge: number) => [
		"Path=/",
		"HttpOnly",
		"SameSite=Lax",
		`Max-Age=${maxAge}`,
		...secure,
	];
	const refreshAttributes = (maxAge: number) => [
		`Path=${REFRESH_COOKIE_PATH}`,
		"HttpOnly",
		"SameSite=Strict",
		`Max-Age=${maxAge}`,
		...secure,
	];
	return {
		refreshToken: () => readCookie(req, names.refresh),
		set(tokens: IssuedTokens) {
			res.appendHeader("Set-Cookie", [
				cookieLine(names.auth, tokens.authToken, authAttributes(tokens.authTokenExpiresIn)),
				cookieLine(
					names.refresh,
					tokens.refreshToken,
					refreshAttributes(tokens.refreshTokenExpiresIn),
				),
			]);
		},
		clear() {
			res.appendHeader("Set-Cookie", [
				cookieLine(names.auth, "", authAttributes(0)),
				cookieLine(names.refresh, "", refreshAttributes(0)),
			]);
		},
	};
}
