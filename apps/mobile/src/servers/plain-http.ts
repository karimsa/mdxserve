/** What the "Not encrypted" badge explains when tapped (A5). */
export const PLAIN_HTTP_EXPLANATION =
	"This address is plain HTTP. Another device on this network can read and change what is sent, including your pairing. Use the Tailscale address when you can.";

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Whether `url` is plain HTTP to another machine: what is sent can be read on the way (A5). */
export function isPlainHttp(url: string | undefined): boolean {
	if (url === undefined || !URL.canParse(url)) return false;
	const parsed = new URL(url);
	return parsed.protocol === "http:" && !LOOPBACK.has(parsed.hostname);
}
