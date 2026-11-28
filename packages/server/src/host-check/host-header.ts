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
		const literal = text.slice(1, close);
		if (!net.isIPv6(literal)) return undefined;
		hostname = canonicalIPv6(literal);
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

/**
 * One spelling per IPv6 address, the one a URL gives it (`fd7a:115c:a1e0::1`), and an
 * IPv4-mapped address as its IPv4 address: a browser turns `http://[::ffff:127.0.0.1]` into
 * `Host: [::ffff:7f00:1]`, while the socket reports `::ffff:127.0.0.1`.
 */
function canonicalIPv6(address: string): string {
	const canonical = new URL(`http://[${address}]/`).hostname.slice(1, -1);
	const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(canonical);
	if (mapped === null) return canonical;
	const high = Number.parseInt(mapped[1] ?? "0", 16);
	const low = Number.parseInt(mapped[2] ?? "0", 16);
	return [high >> 8, high & 0xff, low >> 8, low & 0xff].join(".");
}

/** An address as `os.networkInterfaces()` or a socket reports it, as a `Host` hostname. */
export function addressHostname(address: string): string {
	const lower = address.toLowerCase();
	const withoutZone = lower.split("%")[0] ?? lower;
	return net.isIPv6(withoutZone) ? canonicalIPv6(withoutZone) : withoutZone;
}
