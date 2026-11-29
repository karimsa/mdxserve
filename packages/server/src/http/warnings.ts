import type { AuthMode } from "../auth/open.js";
import { loopbackBindHost, type PermissionMode } from "../servers/bind-host.js";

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

/**
 * A read-only server in mode jwt (the default) is not a public reader: every reader must pair.
 * Said at startup so nobody deploys one by mistake, with the way to make a public one.
 */
export function pairingNotice(auth: AuthMode, permissions: PermissionMode): string[] {
	if (auth !== "jwt" || permissions !== "restricted") return [];
	return [
		"mdxserve: this read-only server requires pairing: each browser and phone must be paired with mdxserve pair before it can read.",
		"  For a public reader anyone can open, start it with --auth none.",
	];
}
