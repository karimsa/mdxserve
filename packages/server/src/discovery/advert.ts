import net from "node:net";
import type { NetworkInterfaceInfo } from "node:os";
import { advertHostname, advertTxtSchema, type AdvertTxt } from "@mdxserve/shared/discovery";
import { loopbackBindHost } from "../servers/bind-host.js";
import type { TailnetAddress } from "../tailscale/serve-config.js";

/** What the advert is built from: the server, what it listens on, and the machine's network. */
export interface AdvertInput {
	identity: { id: string; name: string };
	/** The address the HTTP server listens on (`--host`). */
	boundHost: string;
	port: number;
	/** What `tailscale serve` publishes this server under; empty without Tailscale. */
	tailnetAddresses: readonly Pick<TailnetAddress, "url" | "funnel">[];
	/** `os.networkInterfaces()`. */
	interfaces: NodeJS.Dict<NetworkInterfaceInfo[]>;
}

/** One service instance of `_mdxserve._tcp`. */
export interface Advert {
	/** The DNS-SD instance name: the server's name. */
	instanceName: string;
	/** The host name label, without `.local`. */
	hostname: string;
	port: number;
	txt: AdvertTxt;
	/**
	 * The IPv4 addresses the advert goes out on, which are also the addresses the host name
	 * answers with. Tailscale's addresses are left out: Tailscale does not carry multicast.
	 */
	addresses: string[];
}

export type AdvertPlan =
	| { kind: "ok"; advert: Advert }
	/**
	 * Nothing to advertise. `loopback-only`: no other device could reach the server (D6).
	 * `no-interface`: no network interface to advertise on (Wi-Fi off), or none holds the
	 * address the server listens on.
	 */
	| { kind: "none"; reason: "loopback-only" | "no-interface" };

/** `100.64.0.0/10`, Tailscale's (and carrier-grade NAT's) range. */
function isSharedAddress(address: string): boolean {
	const [first = 0, second = 0] = address.split(".").map((part) => Number.parseInt(part, 10));
	return first === 100 && second >= 64 && second <= 127;
}

function isLinkLocal(address: string): boolean {
	return address.startsWith("169.254.");
}

/**
 * The IPv4 addresses to advertise on: every external interface address outside Tailscale's
 * and the link-local ranges, or only the listener's own address when it listens on one LAN
 * address.
 * @internal Exported for its tests.
 */
export function advertAddresses(
	boundHost: string,
	interfaces: NodeJS.Dict<NetworkInterfaceInfo[]>,
): string[] {
	const usable = Object.values(interfaces)
		.flatMap((entries) => entries ?? [])
		.filter((entry) => entry.family === "IPv4" && !entry.internal)
		.map((entry) => entry.address)
		.filter((address) => !isSharedAddress(address) && !isLinkLocal(address));
	const unique = [...new Set(usable)];
	// A loopback listener is advertised for its tailnet address, so on every interface.
	if (
		net.isIPv4(boundHost) &&
		boundHost !== "0.0.0.0" &&
		loopbackBindHost(boundHost) === undefined
	) {
		return unique.filter((address) => address === boundHost);
	}
	return unique;
}

/**
 * The address the advert should treat the listener as bound to: for a host name (`--host
 * docs.lan`), the address it resolved to when the server listened (`server.address()`), so it
 * gets the same one-interface scoping as an address typed as such.
 */
export function listenerHost(configured: string, boundAddress: string | undefined): string {
	return net.isIP(configured) === 0 && boundAddress !== undefined ? boundAddress : configured;
}

/** A `tailscale serve` URL as an origin: `https://box.tail1234.ts.net:4040`. */
function originOf(url: string): string | undefined {
	return URL.canParse(url) ? new URL(url).origin : undefined;
}

/**
 * What the server advertises, or why it advertises nothing. The TXT record holds the server id
 * and the addresses another device can reach it at, and nothing else: no folder name or path,
 * no version, no permissions mode.
 */
export function buildAdvert(input: AdvertInput): AdvertPlan {
	const hostname = advertHostname(input.identity.id);
	// The advert carries IPv4 addresses only, so a listener on one IPv6 address has no LAN origin.
	const ipv6Only = net.isIPv6(input.boundHost) && input.boundHost !== "::";
	const lanListener = loopbackBindHost(input.boundHost) === undefined && !ipv6Only;
	const preferred =
		input.tailnetAddresses.find((address) => !address.funnel) ?? input.tailnetAddresses[0];
	const origin = preferred === undefined ? undefined : originOf(preferred.url);
	// The app parses the record with the same schema: an address it would refuse is left out.
	const ts = advertTxtSchema.shape.ts.safeParse(origin).success ? origin : undefined;
	if (!lanListener && ts === undefined) return { kind: "none", reason: "loopback-only" };
	const addresses = advertAddresses(input.boundHost, input.interfaces);
	if (addresses.length === 0) return { kind: "none", reason: "no-interface" };
	return {
		kind: "ok",
		advert: {
			instanceName: input.identity.name,
			hostname,
			port: input.port,
			txt: {
				v: advertTxtSchema.shape.v.value,
				id: input.identity.id,
				...(lanListener ? { lan: `http://${hostname}.local:${input.port}` } : {}),
				...(ts === undefined ? {} : { ts }),
			},
			addresses,
		},
	};
}
