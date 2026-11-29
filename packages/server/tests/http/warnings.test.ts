import { expect, it } from "vitest";
import { plainHttpWarning } from "../../src/http/warnings.js";

it("warns about plain HTTP on a non-loopback address and recommends tailscale serve (W2)", () => {
	expect(plainHttpWarning("0.0.0.0", 4040)).toEqual([
		"mdxserve: warning: this server listens on 0.0.0.0 over plain HTTP.",
		"  A device on the network path can read and change everything sent, including pairing links and tokens (a man-in-the-middle attack).",
		"  Recommended: listen on 127.0.0.1 and publish over HTTPS with: tailscale serve --bg --https=443 http://127.0.0.1:4040",
	]);
	for (const host of ["127.0.0.1", "::1", "localhost", "127.0.0.2"])
		expect(plainHttpWarning(host, 4040)).toEqual([]);
});
