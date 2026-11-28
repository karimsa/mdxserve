import type { NetworkInterfaceInfo } from "node:os";
import { describe, expect, it } from "vitest";
import {
	advertAddresses,
	buildAdvert,
	listenerHost,
	type AdvertInput,
} from "../../src/discovery/advert.js";

const ID = "7f0c2c1e-9d3b-4c1a-8e52-0b6f6f1d2a90";

function ipv4(address: string, internal = false): NetworkInterfaceInfo {
	return {
		address,
		netmask: "255.255.255.0",
		family: "IPv4",
		mac: "00:00:00:00:00:00",
		internal,
		cidr: `${address}/24`,
	};
}

const interfaces = {
	lo0: [ipv4("127.0.0.1", true)],
	en0: [ipv4("192.168.1.10")],
	utun4: [ipv4("100.101.102.103")],
	en5: [ipv4("169.254.3.4")],
	en1: [ipv4("10.0.0.5")],
};

function input(overrides: Partial<AdvertInput> = {}): AdvertInput {
	return {
		identity: { id: ID, name: "box" },
		boundHost: "127.0.0.1",
		port: 4040,
		tailnetAddresses: [],
		interfaces,
		...overrides,
	};
}

describe("buildAdvert", () => {
	it("advertises nothing for a loopback server with no tailnet address (D6)", () => {
		expect(buildAdvert(input())).toEqual({ kind: "none", reason: "loopback-only" });
	});

	it("advertises only the tailnet address for a loopback server behind tailscale serve", () => {
		const plan = buildAdvert(
			input({ tailnetAddresses: [{ url: "https://box.tail1234.ts.net:4040/", funnel: false }] }),
		);
		expect(plan).toEqual({
			kind: "ok",
			advert: {
				instanceName: "box",
				hostname: "mdxserve-7f0c2c1e",
				port: 4040,
				txt: { v: "1", id: ID, ts: "https://box.tail1234.ts.net:4040" },
				addresses: ["192.168.1.10", "10.0.0.5"],
			},
		});
	});

	it("adds the .local origin for a server listening on the network", () => {
		const plan = buildAdvert(input({ boundHost: "0.0.0.0" }));
		expect(plan.kind === "ok" && plan.advert.txt).toEqual({
			v: "1",
			id: ID,
			lan: "http://mdxserve-7f0c2c1e.local:4040",
		});
	});

	it("prefers a tailnet address that is not a Funnel address", () => {
		const plan = buildAdvert(
			input({
				tailnetAddresses: [
					{ url: "https://box.tail1234.ts.net/", funnel: true },
					{ url: "https://box.tail1234.ts.net:8443/", funnel: false },
				],
			}),
		);
		expect(plan.kind === "ok" && plan.advert.txt.ts).toBe("https://box.tail1234.ts.net:8443");
	});

	it("takes a Funnel address when it is the only one", () => {
		const plan = buildAdvert(
			input({ tailnetAddresses: [{ url: "https://box.tail1234.ts.net/", funnel: true }] }),
		);
		expect(plan.kind === "ok" && plan.advert.txt.ts).toBe("https://box.tail1234.ts.net");
	});

	it("advertises no IPv4 LAN origin for a server listening on one IPv6 address", () => {
		expect(buildAdvert(input({ boundHost: "2001:db8::10" }))).toEqual({
			kind: "none",
			reason: "loopback-only",
		});
		const plan = buildAdvert(
			input({
				boundHost: "2001:db8::10",
				tailnetAddresses: [{ url: "https://box.tail1234.ts.net/", funnel: false }],
			}),
		);
		expect(plan.kind === "ok" && plan.advert.txt).toEqual({
			v: "1",
			id: ID,
			ts: "https://box.tail1234.ts.net",
		});
	});

	it("advertises nothing with no usable interface (Wi-Fi off)", () => {
		expect(
			buildAdvert(input({ boundHost: "0.0.0.0", interfaces: { lo0: [ipv4("127.0.0.1", true)] } })),
		).toEqual({ kind: "none", reason: "no-interface" });
	});
});

describe("listenerHost", () => {
	it("is the address a host name was bound to, and the configured address otherwise", () => {
		expect(listenerHost("docs.lan", "10.0.0.5")).toBe("10.0.0.5");
		expect(listenerHost("localhost", "127.0.0.1")).toBe("127.0.0.1");
		expect(listenerHost("0.0.0.0", "0.0.0.0")).toBe("0.0.0.0");
		expect(listenerHost("192.168.1.10", "192.168.1.10")).toBe("192.168.1.10");
		expect(listenerHost("docs.lan", undefined)).toBe("docs.lan");
	});

	it("scopes a host-name bind to the one interface it resolved to", () => {
		expect(advertAddresses(listenerHost("docs.lan", "10.0.0.5"), interfaces)).toEqual(["10.0.0.5"]);
	});
});

describe("advertAddresses", () => {
	it("leaves out loopback, Tailscale and link-local addresses", () => {
		expect(advertAddresses("0.0.0.0", interfaces)).toEqual(["192.168.1.10", "10.0.0.5"]);
	});

	it("uses every interface for a loopback listener, which is advertised for its tailnet address", () => {
		expect(advertAddresses("127.0.0.1", interfaces)).toEqual(["192.168.1.10", "10.0.0.5"]);
	});

	it("keeps only the listener's own address when it listens on one", () => {
		expect(advertAddresses("10.0.0.5", interfaces)).toEqual(["10.0.0.5"]);
		expect(advertAddresses("10.9.9.9", interfaces)).toEqual([]);
	});

	it("lists an address once and skips IPv6", () => {
		const v6: NetworkInterfaceInfo = {
			address: "fe80::1",
			netmask: "ffff:ffff:ffff:ffff::",
			family: "IPv6",
			mac: "00:00:00:00:00:00",
			internal: false,
			cidr: "fe80::1/64",
			scopeid: 4,
		};
		expect(
			advertAddresses("::", { en0: [ipv4("192.168.1.10"), v6], bridge0: [ipv4("192.168.1.10")] }),
		).toEqual(["192.168.1.10"]);
	});
});

describe("buildAdvert and the shared schema", () => {
	it("leaves out a tailnet address too long for the record", () => {
		const long = `https://${["a", "b", "c", "d"].map((letter) => letter.repeat(60)).join(".")}.ts.net/`;
		const plan = buildAdvert(
			input({ boundHost: "0.0.0.0", tailnetAddresses: [{ url: long, funnel: false }] }),
		);
		expect(plan.kind === "ok" && plan.advert.txt.ts).toBeUndefined();
	});
});
