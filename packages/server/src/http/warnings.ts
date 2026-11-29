import { loopbackBindHost } from "../servers/bind-host.js";

/**
 * W2: the lines startup prints on stderr when the server listens on a non-loopback address,
 * in both auth modes. Empty for a loopback bind.
 */
export function plainHttpWarning(host: string, port: number): string[] {
	if (loopbackBindHost(host) !== undefined) return [];
	return [
		`mdxserve: warning: this server listens on ${host} over plain HTTP.`,
		"  A device on the network path can read and change everything sent, including pairing links and tokens (a man-in-the-middle attack).",
		`  Recommended: listen on 127.0.0.1 and publish over HTTPS with: tailscale serve --bg --https=443 http://127.0.0.1:${port}`,
	];
}
