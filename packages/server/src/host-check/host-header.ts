import net from "node:net";

/** A parsed `Host` value: the hostname lower-cased and without IPv6 brackets, and its port if any. */
export interface ParsedHost {
	hostname: string;
	port: number | undefined;
}

/** Longest `Host` value accepted; a DNS name is at most 253 characters. */
const MAX_HOST_LENGTH = 300;
/** A DNS name or an IPv4 address: labels of letters, digits, hyphens and underscores, joined by dots. */
const NAME = /^[a-z0-9_-]+(\.[a-z0-9_-]+)*$/;
const PORT = /^[0-9]{1,5}$/;

function parsePort(text: string): number | undefined {
	if (!PORT.test(text)) return undefined;
	const port = Number.parseInt(text, 10);
	return port >= 1 && port <= 65535 ? port : undefined;
}

/**
 * Parse a `Host` header value strictly: `name[:port]`, `ipv4[:port]` or `[ipv6][:port]`.
 * Anything else (an empty value, an unbracketed IPv6 address, a path, user info, an empty or
 * out-of-range port) is undefined.
 */
export function parseHost(value: string): ParsedHost | undefined {
	const text = value.trim().toLowerCase();
	if (text === "" || text.length > MAX_HOST_LENGTH) return undefined;
	let hostname: string;
	let rest: string;
	if (text.startsWith("[")) {
		const close = text.indexOf("]");
		if (close === -1) return undefined;
		hostname = text.slice(1, close);
		if (!net.isIPv6(hostname)) return undefined;
		rest = text.slice(close + 1);
	} else {
		const colon = text.indexOf(":");
		hostname = colon === -1 ? text : text.slice(0, colon);
		rest = colon === -1 ? "" : text.slice(colon);
		if (!NAME.test(hostname)) return undefined;
	}
	if (rest === "") return { hostname, port: undefined };
	if (!rest.startsWith(":")) return undefined;
	const port = parsePort(rest.slice(1));
	return port === undefined ? undefined : { hostname, port };
}

/** An address as `os.networkInterfaces()` or a socket reports it, as a `Host` hostname. */
export function addressHostname(address: string): string {
	const lower = address.toLowerCase();
	const withoutZone = lower.split("%")[0] ?? lower;
	return withoutZone.startsWith("::ffff:") && net.isIPv4(withoutZone.slice(7))
		? withoutZone.slice(7)
		: withoutZone;
}
