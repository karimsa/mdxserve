import { describe, expect, it } from "vitest";
import { addressHostname, parseHost } from "../../src/host-check/host-header.js";

describe("parseHost", () => {
	it("parses names, IPv4 and bracketed IPv6, with and without a port, lower-cased", () => {
		expect(parseHost("localhost:4040")).toEqual({ hostname: "localhost", port: 4040 });
		expect(parseHost("Box.Tail1234.TS.net")).toEqual({
			hostname: "box.tail1234.ts.net",
			port: undefined,
		});
		expect(parseHost("192.168.1.5:80")).toEqual({ hostname: "192.168.1.5", port: 80 });
		expect(parseHost("[::1]:4040")).toEqual({ hostname: "::1", port: 4040 });
		expect(parseHost("[FD7A:115C:A1E0::1]")).toEqual({
			hostname: "fd7a:115c:a1e0::1",
			port: undefined,
		});
		expect(parseHost(" localhost:4040 ")).toEqual({ hostname: "localhost", port: 4040 });
	});

	it("refuses anything that is not a host", () => {
		for (const value of [
			"",
			" ",
			"::1",
			"[::1",
			"[not-v6]:80",
			"[::1]x",
			"localhost:",
			"localhost:0",
			"localhost:65536",
			"localhost:4040:1",
			"localhost:+80",
			"user@localhost",
			"localhost/path",
			"http://localhost",
			"local host",
			"a..b",
			".a",
			"a.",
			"x".repeat(301),
		]) {
			expect(parseHost(value), value).toBeUndefined();
		}
	});
});

describe("IPv6 spellings", () => {
	it("gives a bracketed literal and a socket address the same canonical form", () => {
		expect(parseHost("[FD7A:115C:A1E0:0:0:0:0:1]:4040")).toEqual({
			hostname: "fd7a:115c:a1e0::1",
			port: 4040,
		});
		expect(addressHostname("fd7a:115c:a1e0:0000:0000:0000:0000:0001")).toBe("fd7a:115c:a1e0::1");
		// What a browser and Node's URL send for `http://[::ffff:127.0.0.1]:4040`.
		expect(parseHost("[::ffff:7f00:1]:4040")).toEqual({ hostname: "127.0.0.1", port: 4040 });
		expect(parseHost("[::ffff:127.0.0.1]:4040")).toEqual({ hostname: "127.0.0.1", port: 4040 });
		expect(addressHostname("::ffff:7f00:1")).toBe("127.0.0.1");
	});
});

describe("addressHostname", () => {
	it("unmaps IPv4-mapped IPv6 addresses, drops a zone and lower-cases", () => {
		expect(addressHostname("::ffff:192.168.1.5")).toBe("192.168.1.5");
		expect(addressHostname("FE80::1%en0")).toBe("fe80::1");
		expect(addressHostname("127.0.0.1")).toBe("127.0.0.1");
	});
});
