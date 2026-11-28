import { describe, expect, it } from "vitest";
import {
	buildAllowlist,
	isAllowed,
	parseAllowHost,
	type Connection,
} from "../../src/host-check/allowlist.js";
import { parseHost } from "../../src/host-check/host-header.js";
import { input, LOOPBACK, NETWORK_NAMES } from "./fixtures.js";

const fromLoopback: Connection = {
	localAddress: "127.0.0.1",
	localPort: 4040,
	remoteAddress: "127.0.0.1",
};
const fromLan: Connection = {
	localAddress: "192.168.1.5",
	localPort: 4040,
	remoteAddress: "192.168.1.20",
};

function allows(
	allowlist: ReturnType<typeof buildAllowlist>,
	host: string,
	connection: Connection,
) {
	const parsed = parseHost(host);
	if (parsed === undefined) throw new Error(`unparsable ${host}`);
	return isAllowed(allowlist, parsed, connection);
}

function bracket(hostname: string): string {
	return hostname.includes(":") ? `[${hostname}]` : hostname;
}

describe("buildAllowlist on a loopback listener", () => {
	const allowlist = buildAllowlist(input("127.0.0.1"));

	it("answers the loopback names on the listening port", () => {
		for (const name of LOOPBACK) {
			expect(allows(allowlist, `${bracket(name)}:4040`, fromLoopback), name).toBe(true);
		}
	});

	it("answers no LAN, tailnet or .local name, which a LAN attacker could point at loopback", () => {
		for (const name of NETWORK_NAMES) {
			expect(allows(allowlist, `${bracket(name)}:4040`, fromLoopback), name).toBe(false);
		}
	});

	it("refuses a rebinding name and a port mismatch", () => {
		expect(allows(allowlist, "evil.example:4040", fromLoopback)).toBe(false);
		expect(allows(allowlist, "evil.example", fromLoopback)).toBe(false);
		expect(allows(allowlist, "localhost:4041", fromLoopback)).toBe(false);
		expect(allows(allowlist, "localhost", fromLoopback)).toBe(false);
	});

	it("answers a name without a port only on port 80", () => {
		expect(allows(allowlist, "localhost", { ...fromLoopback, localPort: 80 })).toBe(true);
		expect(allows(allowlist, "localhost:80", { ...fromLoopback, localPort: 80 })).toBe(true);
	});

	it("answers the address the connection arrived on (127.0.0.2, a mapped address)", () => {
		expect(
			allows(allowlist, "127.0.0.2:4040", { ...fromLoopback, localAddress: "127.0.0.2" }),
		).toBe(true);
		expect(
			allows(allowlist, "10.0.0.5:4040", { ...fromLoopback, localAddress: "::ffff:10.0.0.5" }),
		).toBe(true);
	});
});

describe("buildAllowlist on a wildcard listener", () => {
	for (const bind of ["0.0.0.0", "::"]) {
		it(`answers every interface address and the machine's names on ${bind}`, () => {
			const allowlist = buildAllowlist(input(bind));
			for (const name of [...LOOPBACK, ...NETWORK_NAMES]) {
				expect(allows(allowlist, `${bracket(name)}:4040`, fromLan), name).toBe(true);
			}
			expect(allows(allowlist, "karims-mbp.tail1234.ts.net:4041", fromLan)).toBe(false);
			expect(allows(allowlist, "evil.example:4040", fromLan)).toBe(false);
			expect(allows(allowlist, "192.168.1.6:4040", fromLan)).toBe(false);
		});
	}

	it("answers the machine's host name whether or not os.hostname() ends in .local", () => {
		const allowlist = buildAllowlist(input("0.0.0.0", { machineHostname: "Studio" }));
		expect(allows(allowlist, "studio:4040", fromLan)).toBe(true);
		expect(allows(allowlist, "studio.local:4040", fromLan)).toBe(true);
	});

	it("leaves the MagicDNS name out without one", () => {
		const allowlist = buildAllowlist(input("0.0.0.0", { tailnetDnsName: undefined }));
		expect(allows(allowlist, "karims-mbp.tail1234.ts.net:4040", fromLan)).toBe(false);
	});
});

describe("buildAllowlist on a concrete listener", () => {
	it("answers the bound address only, not the other interfaces", () => {
		const allowlist = buildAllowlist(input("192.168.1.5"));
		expect(allows(allowlist, "192.168.1.5:4040", fromLan)).toBe(true);
		expect(allows(allowlist, "mdxserve-7f0c2c1e.local:4040", fromLan)).toBe(true);
		expect(
			allows(allowlist, "100.101.102.103:4040", { ...fromLan, localAddress: "192.168.1.5" }),
		).toBe(false);
	});

	it("answers the --host value when it is a name", () => {
		const allowlist = buildAllowlist(input("docs.lan", { listenAddress: "192.168.1.5" }));
		expect(allows(allowlist, "docs.lan:4040", fromLan)).toBe(true);
		expect(allows(allowlist, "DOCS.LAN:4040", fromLan)).toBe(true);
		expect(allows(allowlist, "docs.lan:4041", fromLan)).toBe(false);
	});
});

describe("tailscale serve hosts", () => {
	const allowlist = buildAllowlist(
		input("127.0.0.1", {
			serveHosts: new Set(["karims-mbp.tail1234.ts.net", "karims-mbp.tail1234.ts.net:8443"]),
		}),
	);

	it("are answered as whole values on a connection from loopback, whatever port it arrived on", () => {
		expect(allows(allowlist, "karims-mbp.tail1234.ts.net", fromLoopback)).toBe(true);
		expect(allows(allowlist, "karims-mbp.tail1234.ts.net:443", fromLoopback)).toBe(true);
		expect(allows(allowlist, "Karims-MBP.tail1234.ts.net:8443", fromLoopback)).toBe(true);
	});

	it("are refused from another address or on another port", () => {
		expect(
			allows(allowlist, "karims-mbp.tail1234.ts.net", { ...fromLan, remoteAddress: "100.64.0.9" }),
		).toBe(false);
		expect(allows(allowlist, "karims-mbp.tail1234.ts.net:9999", fromLoopback)).toBe(false);
	});
});

describe("--allow-host", () => {
	it("parses a name, an address and either with a port", () => {
		expect(parseAllowHost("docs.example.com")).toEqual({
			kind: "ok",
			host: { hostname: "docs.example.com", port: undefined },
		});
		expect(parseAllowHost("Docs.Example.com:8443")).toEqual({
			kind: "ok",
			host: { hostname: "docs.example.com", port: 8443 },
		});
		expect(parseAllowHost("[fd00::1]:80")).toEqual({
			kind: "ok",
			host: { hostname: "fd00::1", port: 80 },
		});
	});

	it("refuses a scheme, a path, user info and an empty value", () => {
		for (const value of ["https://docs.example.com", "docs.example.com/", "me@docs", "", "docs:"]) {
			const parsed = parseAllowHost(value);
			expect(parsed.kind, value).toBe("invalid");
			if (parsed.kind === "invalid") expect(parsed.message).toContain("--allow-host");
		}
	});

	it("answers a name without a port on any port, and one with a port on it (or 80/443 when omitted)", () => {
		const allowHosts = ["docs.lan", "proxy.example:443", "alt.example:8443"].map((value) => {
			const parsed = parseAllowHost(value);
			if (parsed.kind !== "ok") throw new Error(value);
			return parsed.host;
		});
		const allowlist = buildAllowlist(input("127.0.0.1", { allowHosts }));
		expect(allows(allowlist, "docs.lan", fromLoopback)).toBe(true);
		expect(allows(allowlist, "docs.lan:1", fromLoopback)).toBe(true);
		expect(allows(allowlist, "proxy.example", fromLoopback)).toBe(true);
		expect(allows(allowlist, "proxy.example:443", fromLoopback)).toBe(true);
		expect(allows(allowlist, "proxy.example:444", fromLoopback)).toBe(false);
		expect(allows(allowlist, "alt.example", fromLoopback)).toBe(false);
		expect(allows(allowlist, "alt.example:8443", fromLoopback)).toBe(true);
		expect(allows(allowlist, "sub.docs.lan", fromLoopback)).toBe(false);
	});
});
