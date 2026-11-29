import { describe, expect, it } from "@jest/globals";
import { sessionHeadersFor } from "../src/document/asset-headers";

const ORIGIN = "https://box.ts.net:4040";
const BEARER = { Authorization: "Bearer token" };

describe("which images carry the session (A2)", () => {
	const headers = sessionHeadersFor(ORIGIN, "token");

	it("sends it to the server's own origin", () => {
		expect(headers(`${ORIGIN}/__mdxserve/getAsset?path=%2Fdocs%2Fa.png`)).toEqual(BEARER);
		// The same origin written another way is still the server.
		expect(headers("https://BOX.ts.net:4040/x.png")).toEqual(BEARER);
		expect(headers(`${ORIGIN}?path=x`)).toEqual(BEARER);
	});

	it.each([
		["another site", "https://images.example/x.png"],
		["the same host on another port", "https://box.ts.net:4041/x.png"],
		["the same host over plain HTTP", "http://box.ts.net:4040/x.png"],
		["a look-alike host that starts with the origin", "https://box.ts.net:4040.evil.example/x.png"],
		["a host after credentials", "https://box.ts.net:4040@evil.example/x.png"],
		["something that is not a URL", "not a url"],
	])("sends nothing to %s", (_, url) => {
		expect(headers(url)).toBeUndefined();
	});

	it("treats a default port written out as the same origin", () => {
		expect(
			sessionHeadersFor("https://box.ts.net", "token")("https://box.ts.net:443/x.png"),
		).toEqual(BEARER);
	});

	it("sends nothing without a token or an origin", () => {
		expect(sessionHeadersFor(ORIGIN, undefined)(`${ORIGIN}/x.png`)).toBeUndefined();
		expect(sessionHeadersFor(undefined, "token")(`${ORIGIN}/x.png`)).toBeUndefined();
	});
});
