import { expect, it } from "vitest";
import { pairingNotice, plainHttpWarning } from "../../src/http/warnings.js";

it("warns about plain HTTP on a non-loopback address and recommends tailscale serve (W2)", () => {
	expect(plainHttpWarning("0.0.0.0", 4040)).toEqual([
		"mdxserve: warning: this server listens on 0.0.0.0 over plain HTTP.",
		"  Anyone on that network path can read everything sent and change it on the way, a man-in-the-middle attack.",
		"  LAN mode is not recommended. Listen on 127.0.0.1 and publish over HTTPS with: tailscale serve --bg --https=443 http://127.0.0.1:4040",
	]);
	for (const host of ["127.0.0.1", "::1", "localhost", "127.0.0.2"])
		expect(plainHttpWarning(host, 4040)).toEqual([]);
});

it("tells a read-only server that needs pairing how to be a public reader instead", () => {
	expect(pairingNotice("jwt", "restricted")).toEqual([
		"mdxserve: this read-only server requires pairing: each browser and phone must be paired with mdxserve pair before it can read.",
		"  For a public reader anyone can open, start it with --auth none.",
	]);
	expect(pairingNotice("jwt", "full")).toEqual([]);
	expect(pairingNotice("none", "restricted")).toEqual([]);
});
