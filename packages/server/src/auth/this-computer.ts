import { isIP } from "node:net";
import { loopbackBindHost } from "../servers/bind-host.js";
import { browserKind } from "./label.js";
import type { ThisComputer } from "./paired-devices.js";

/** A loopback peer address: 127.0.0.0/8, `::1`, or IPv4 loopback mapped into IPv6. */
function isLoopbackAddress(address: string | undefined): boolean {
	if (address === undefined) return false;
	const unmapped = address.toLowerCase().startsWith("::ffff:") ? address.slice(7) : address;
	if (isIP(unmapped) === 4) return unmapped.startsWith("127.");
	return isIP(unmapped) === 6 && loopbackBindHost(unmapped) === "::1";
}

/** Whether a `Host` header names a loopback address: `localhost`, `127.x.x.x` or `[::1]`, any port. */
function isLoopbackHost(host: string | undefined): boolean {
	if (host === undefined || host === "") return false;
	let hostname: string;
	try {
		hostname = new URL(`http://${host}`).hostname;
	} catch {
		return false;
	}
	const bare = hostname.startsWith("[") ? hostname.slice(1, -1) : hostname;
	return loopbackBindHost(bare) !== undefined;
}

/** The origin a request was made at: its `Origin` header when it has one, else its `Host`. */
function originOf(origin: string | undefined, host: string): string | undefined {
	try {
		return new URL(origin ?? `http://${host}`).origin;
	} catch {
		return undefined;
	}
}

/**
 * Where a browser pairing on this computer paired, or undefined when the pairing is not on this
 * computer (S5, S6). On this computer means all three: a loopback peer, a loopback `Host`, and no
 * `X-Forwarded-For`, because `tailscale serve` and other proxies on this computer also arrive over
 * loopback, for a browser elsewhere. Only a browser (`cookie`) is recorded: the app pairs for its
 * tokens and is never opened with `open -a`.
 */
export function thisComputerOf(request: {
	remoteAddress?: string;
	host?: string;
	forwardedFor?: string;
	origin?: string;
	userAgent?: string;
	transport: "cookie" | "body";
}): ThisComputer | undefined {
	if (request.transport !== "cookie") return undefined;
	if (request.forwardedFor !== undefined) return undefined;
	if (!isLoopbackAddress(request.remoteAddress) || !isLoopbackHost(request.host)) return undefined;
	const origin = originOf(request.origin, request.host ?? "");
	if (origin === undefined || !isLoopbackHost(new URL(origin).host)) return undefined;
	const browser = browserKind(request.userAgent);
	return browser === undefined ? { origin } : { origin, browser };
}
