import type http from "node:http";
import type { HostCheckService, HostRequest } from "../host-check/service.js";

const LOOPBACK_NAMES = new Set(["localhost", "127.0.0.1", "::1", "::ffff:127.0.0.1"]);

/**
 * The hostname part of a `Host` header: port stripped, IPv6 brackets removed, lower-cased.
 * @internal Exported for its tests.
 */
export function hostnameOf(hostHeader: string): string {
	const trimmed = hostHeader.trim().toLowerCase();
	if (trimmed.startsWith("[")) {
		const close = trimmed.indexOf("]");
		return close === -1 ? trimmed : trimmed.slice(1, close);
	}
	const colon = trimmed.lastIndexOf(":");
	// An unbracketed IPv6 literal has several colons and no port.
	if (colon === -1 || trimmed.indexOf(":") !== colon) return trimmed;
	return trimmed.slice(0, colon);
}

/**
 * Whether a request's `Host` header names this machine, so that a same-machine
 * privilege (rendering served docs, mounting roots) may be granted to it.
 *
 * A loopback remote address alone is not enough: a DNS-rebinding page makes
 * the browser resolve `attacker.example` to 127.0.0.1 and then send ordinary
 * same-origin requests here, which arrive from loopback but carry
 * `Host: attacker.example:<port>`. A legitimate same-machine caller — the
 * browser on a printed URL, the stdio bridge on the registered host — always
 * names a loopback host or the exact address the connection arrived on
 * (`localAddress`; for the bridge that is the `--host` address it looked up).
 */
export function isTrustedHost(
	hostHeader: string | undefined,
	localAddress: string | undefined,
): boolean {
	if (!hostHeader) return false;
	const hostname = hostnameOf(hostHeader);
	if (LOOPBACK_NAMES.has(hostname)) return true;
	if (localAddress === undefined) return false;
	const local = localAddress.toLowerCase();
	return hostname === local || (local.startsWith("::ffff:") && hostname === local.slice(7));
}

/**
 * A same-origin request either omits `Origin` (a plain navigation, or a
 * fetch without CORS) or sends one whose host matches the `Host` header it
 * arrived on. Anything else, including an unparsable or `null` origin, is
 * cross-origin.
 */
export function isSameOrigin(origin: string | undefined, hostHeader: string | undefined): boolean {
	if (origin === undefined) return true;
	let originHost: string;
	try {
		originHost = new URL(origin).host;
	} catch {
		return false;
	}
	return originHost === hostHeader;
}

/**
 * The handshake check the live update socket runs: an `Origin`, when sent, must name the
 * `Host` the request arrived on, so another site's page cannot listen, and the `Host` must be
 * one of this server's own (`HostCheckService`, the check every HTTP request goes through), so a
 * page that rebinds its DNS name to this machine cannot either. That holds in both permission
 * modes.
 */
export function liveUpdatePeerCheck(
	hosts: Pick<HostCheckService, "check">,
): (req: http.IncomingMessage) => Promise<boolean> {
	return async (req) => {
		if (!isSameOrigin(req.headers.origin, req.headers.host)) return false;
		const result = await hosts.check(hostRequest(req));
		if (result.kind === "refused" && result.logLine !== undefined) console.error(result.logLine);
		return result.kind === "allowed";
	};
}

/** What `HostCheckService.check` reads of a request. */
export function hostRequest(req: http.IncomingMessage): HostRequest {
	return {
		host: req.headers.host,
		localAddress: req.socket.localAddress,
		localPort: req.socket.localPort,
		remoteAddress: req.socket.remoteAddress,
	};
}
