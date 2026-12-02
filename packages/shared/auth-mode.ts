/**
 * The auth modes a server runs in, and how a client pairs with a server from the mode
 * `getServerInfo` reports. Design: `docs/designs/open-pairing.md`.
 */

/** `code`: pairing needs a pairing code. `open`: any browser or phone may pair. */
export const AUTH_MODES = ["code", "open"] as const;
export type AuthMode = (typeof AUTH_MODES)[number];

/**
 * How a client pairs with a server, read from `getServerInfo().auth`:
 * - `code`: with a pairing code. Servers before auth mode `code` report it as `jwt`.
 * - `open`: without a pairing code.
 * - `none`: not at all. Only servers before auth mode `open` report `none`, or no mode.
 * - `unknown`: a mode this client does not know; the client asks the reader to update it.
 */
export type PairingKind = "code" | "open" | "none" | "unknown";

export function pairingKindOf(auth: string | undefined): PairingKind {
	if (auth === "code" || auth === "jwt") return "code";
	if (auth === "open") return "open";
	if (auth === undefined || auth === "none") return "none";
	return "unknown";
}
