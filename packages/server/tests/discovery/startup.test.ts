import { describe, expect, it } from "vitest";
import { discoveryReport } from "../../src/discovery/startup.js";
import { advert } from "./fixtures.js";

describe("discoveryReport", () => {
	it("says where the server is advertised and how to turn it off (D3)", () => {
		expect(
			discoveryReport(
				{ kind: "published", instanceName: "box", advert: advert() },
				"restricted",
				"open",
			),
		).toEqual([
			'Advertising on the local network as "box" (_mdxserve._tcp): http://mdxserve-7f0c2c1e.local:4040. Turn off with --no-advertise.',
		]);
	});

	it("warns that a full server on the network can be found and edited", () => {
		const lines = discoveryReport(
			{ kind: "published", instanceName: "box", advert: advert() },
			"full",
			"open",
		);
		expect(lines[1]).toBe(
			"Anyone on this network can find this server, pair with it and edit the documents it serves.",
		);
	});

	it("says that reading a code server on the network needs pairing, over an unencrypted connection", () => {
		for (const permissions of ["full", "restricted"] as const) {
			const lines = discoveryReport(
				{ kind: "published", instanceName: "box", advert: advert() },
				permissions,
				"code",
			);
			expect(lines[1]).toBe(
				"Anyone on this network can find this server. Reading it needs pairing; the connection is not encrypted.",
			);
		}
	});

	it("says tailnet address only for a loopback server", () => {
		const loopback = advert({
			txt: { v: "1", id: advert().txt.id, ts: "https://box.tail1234.ts.net" },
		});
		expect(
			discoveryReport(
				{ kind: "published", instanceName: "box (2)", advert: loopback },
				"full",
				"open",
			),
		).toEqual([
			'Advertising on the local network as "box (2)" (_mdxserve._tcp): tailnet address only. Turn off with --no-advertise.',
		]);
	});

	it("prints a failure once and nothing for the other results", () => {
		expect(discoveryReport({ kind: "failed", message: "bind EACCES" }, "full", "open")).toEqual([
			"mdxserve: could not advertise on the local network: bind EACCES. The server runs without it.",
		]);
		for (const kind of ["unchanged", "withdrawn"] as const)
			expect(discoveryReport({ kind }, "full", "open")).toEqual([]);
		expect(discoveryReport({ kind: "none", reason: "loopback-only" }, "full", "open")).toEqual([]);
	});
});
