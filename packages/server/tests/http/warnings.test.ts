import { expect, it } from "vitest";
import { pairingNotice, plainHttpWarning } from "../../src/http/warnings.js";

it("warns about plain HTTP on a non-loopback address and recommends tailscale serve (W2)", () => {
	expect(plainHttpWarning("0.0.0.0", 4040)).toEqual([
		"mdxserve: warning: this server listens on 0.0.0.0 over plain HTTP.",
		"  Anyone on that network path can read everything sent and change it on the way, a man-in-the-middle attack.",
		"  Serving beyond this computer over plain HTTP is not recommended. Listen on 127.0.0.1 and publish over HTTPS with: tailscale serve --bg --https=443 http://127.0.0.1:4040",
	]);
	for (const host of ["127.0.0.1", "::1", "localhost", "127.0.0.2"])
		expect(plainHttpWarning(host, 4040)).toEqual([]);
});

it("tells a read-only server in mode code that it still requires pairing", () => {
	expect(pairingNotice("code", "restricted")).toEqual([
		"mdxserve: this read-only server requires pairing: each browser and phone must be paired with mdxserve devices pair before it can read.",
	]);
	expect(pairingNotice("code", "full")).toEqual([]);
});

it("tells a server in mode open, in any permission mode, that anyone who reaches it can pair", () => {
	for (const permissions of ["full", "restricted"] as const) {
		expect(pairingNotice("open", permissions)).toEqual([
			"mdxserve: auth mode open: anyone who can reach this server can pair a browser or phone with it and read it; see who has with mdxserve devices list.",
		]);
	}
});
