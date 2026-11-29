import { loopbackBindHost } from "../servers/bind-host.js";

/**
 * W2: the lines startup prints on stderr when the server listens on a non-loopback address,
 * in both auth modes. Empty for a loopback bind.
 */
export function plainHttpWarning(host: string, port: number): string[] {
	if (loopbackBindHost(host) !== undefined) return [];
	return [
		`mdxserve: warning: this server listens on ${host} over plain HTTP.`,
		"  Anyone on that network path can read everything sent and change it on the way, a man-in-the-middle attack.",
		`  LAN mode is not recommended. Listen on 127.0.0.1 and publish over HTTPS with: tailscale serve --bg --https=443 http://127.0.0.1:${port}`,
	];
}
