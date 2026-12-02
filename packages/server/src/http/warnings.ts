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
		`  Serving beyond this computer over plain HTTP is not recommended. Listen on 127.0.0.1 and publish over HTTPS with: tailscale serve --bg --https=443 http://127.0.0.1:${port}`,
	];
}

/**
 * A read-only server in mode jwt (the default) still requires pairing. Said at startup so
 * nobody expects it to be open to whoever can reach it.
 */
export function pairingNotice(auth: AuthMode, permissions: PermissionMode): string[] {
	if (auth !== "jwt" || permissions !== "restricted") return [];
	return [
		"mdxserve: this read-only server requires pairing: each browser and phone must be paired with mdxserve pair before it can read.",
	];
}
