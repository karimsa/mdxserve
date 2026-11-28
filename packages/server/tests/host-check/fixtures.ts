import type { NetworkInterfaceInfo } from "node:os";
import type { AllowlistInput } from "../../src/host-check/allowlist.js";

function entry(address: string, internal = false): NetworkInterfaceInfo {
	const family = address.includes(":") ? "IPv6" : "IPv4";
	return {
		address,
		netmask: family === "IPv4" ? "255.255.255.0" : "ffff:ffff:ffff:ffff::",
		family,
		mac: "00:00:00:00:00:00",
		internal,
		cidr: null,
		...(family === "IPv6" ? { scopeid: 0 } : {}),
	} as NetworkInterfaceInfo;
}

/** A laptop on Wi-Fi and on a tailnet. */
export const interfaces: NodeJS.Dict<NetworkInterfaceInfo[]> = {
	lo0: [entry("127.0.0.1", true), entry("::1", true)],
	en0: [entry("192.168.1.5"), entry("fe80::1c2b:3a4d:5e6f:7081")],
	utun4: [entry("100.101.102.103"), entry("fd7a:115c:a1e0::1234")],
};

export const SERVER_ID = "7f0c2c1e-4b5a-4c3d-9e8f-0123456789ab";

/** What a server bound to `bindHost` knows about itself on that laptop. */
export function input(bindHost: string, overrides: Partial<AllowlistInput> = {}): AllowlistInput {
	return {
		bindHost,
		listenAddress: bindHost,
		interfaces,
		machineHostname: "Karims-MBP.local",
		serverId: SERVER_ID,
		tailnetDnsName: "karims-mbp.tail1234.ts.net",
		serveHosts: new Set(),
		allowHosts: [],
		...overrides,
	};
}

/** The names a server reachable off loopback on that laptop answers, besides loopback. */
export const NETWORK_NAMES = [
	"192.168.1.5",
	"fe80::1c2b:3a4d:5e6f:7081",
	"100.101.102.103",
	"fd7a:115c:a1e0::1234",
	"karims-mbp",
	"karims-mbp.local",
	"mdxserve-7f0c2c1e.local",
	"karims-mbp.tail1234.ts.net",
];

export const LOOPBACK = ["localhost", "127.0.0.1", "::1"];
