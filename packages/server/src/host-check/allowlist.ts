import net from "node:net";
import type { NetworkInterfaceInfo } from "node:os";
import { advertHostname } from "@mdxserve/shared/discovery";
import { loopbackBindHost } from "../servers/bind-host.js";
import { addressHostname, parseHost, type ParsedHost } from "./host-header.js";

/** What the server knows about itself, from which its allowlist is built. */
export interface AllowlistInput {
	/** `--host` as resolved by `resolveBindPermissions` (a loopback name already an address). */
	bindHost: string;
	/** The address the listener is bound to (`server.address().address`). */
	listenAddress: string;
	/** `os.networkInterfaces()`. */
	interfaces: NodeJS.Dict<NetworkInterfaceInfo[]>;
	/** `os.hostname()`. */
	machineHostname: string;
	/** The server id; its first eight hex digits name the Bonjour host `mdxserve-<id8>.local`. */
	serverId: string;
	/** This machine's MagicDNS name, without the trailing dot; empty or undefined without one. */
	tailnetDnsName: string | undefined;
	/** The `Host` values `tailscale serve` publishes this server under (`TailnetHosts.current()`). */
	serveHosts: ReadonlySet<string>;
	/** `--allow-host` values, parsed. */
	allowHosts: readonly ParsedHost[];
}

/** The hosts a server answers, built by `buildAllowlist`. */
export interface Allowlist {
	/** Hostnames accepted with the port the connection arrived on (or none on port 80). */
	names: ReadonlySet<string>;
	/** `tailscale serve` hosts, accepted as whole values on a connection from loopback. */
	serveHosts: ReadonlySet<string>;
	/** `--allow-host` values: a hostname with any port, or with the port it names. */
	allowHosts: readonly ParsedHost[];
}

/** The socket side of a request. */
export interface Connection {
	localAddress: string | undefined;
	localPort: number | undefined;
	remoteAddress: string | undefined;
}

const LOOPBACK_NAMES = ["localhost", "127.0.0.1", "::1"];
const WILDCARD_ADDRESSES = new Set(["0.0.0.0", "::"]);

function isLoopback(address: string): boolean {
	return loopbackBindHost(addressHostname(address)) !== undefined;
}

/**
 * Whether other machines can reach the listener: it is bound to neither a loopback name nor a
 * loopback address.
 */
function reachableOffLoopback(input: AllowlistInput): boolean {
	return !isLoopback(input.bindHost) && !isLoopback(input.listenAddress);
}

function interfaceAddresses(input: AllowlistInput): string[] {
	const listen = addressHostname(input.listenAddress);
	if (!WILDCARD_ADDRESSES.has(listen)) return [listen];
	return Object.values(input.interfaces)
		.flatMap((entries) => entries ?? [])
		.filter((entry) => !entry.internal)
		.map((entry) => addressHostname(entry.address));
}

function hostnameForms(machineHostname: string): string[] {
	const lower = machineHostname.trim().toLowerCase();
	if (lower === "") return [];
	const bare = lower.endsWith(".local") ? lower.slice(0, -".local".length) : lower;
	return bare === "" ? [] : [bare, `${bare}.local`];
}

function tailnetForms(dnsName: string | undefined): string[] {
	const lower = (dnsName ?? "").trim().toLowerCase().replace(/\.$/, "");
	if (lower === "") return [];
	const [label = ""] = lower.split(".");
	return label === "" || label === lower ? [lower] : [lower, label];
}

/**
 * The hosts this server answers. Always: the loopback names and the `--host` value when it is a
 * name. When other machines can reach the listener, also: its interface addresses (every
 * external one for a wildcard bind, the bound address otherwise), this machine's host name with
 * and without `.local`, the Bonjour name `mdxserve-<id8>.local`, and the MagicDNS name with its
 * first label. A `.local` name is answered by whoever answers mDNS on the LAN, so a server that
 * only listens on loopback never accepts one. The address a connection arrived on is accepted by
 * `isAllowed` itself.
 */
export function buildAllowlist(input: AllowlistInput): Allowlist {
	const names = new Set<string>(LOOPBACK_NAMES);
	const bind = input.bindHost.trim().toLowerCase();
	if (net.isIP(bind) === 0 && !WILDCARD_ADDRESSES.has(bind) && parseHost(bind) !== undefined) {
		names.add(bind);
	}
	if (reachableOffLoopback(input)) {
		for (const address of interfaceAddresses(input)) names.add(address);
		for (const name of hostnameForms(input.machineHostname)) names.add(name);
		names.add(`${advertHostname(input.serverId)}.local`);
		for (const name of tailnetForms(input.tailnetDnsName)) names.add(name);
	}
	return {
		names,
		serveHosts: new Set([...input.serveHosts].map((host) => host.toLowerCase())),
		allowHosts: input.allowHosts,
	};
}

/** A `Host` value as `tailscale serve` hosts are written: the port left out for 443. */
function serveForm(host: ParsedHost): string {
	const hostname = host.hostname.includes(":") ? `[${host.hostname}]` : host.hostname;
	return host.port === undefined || host.port === 443 ? hostname : `${hostname}:${host.port}`;
}

function matchesAllowHost(entry: ParsedHost, host: ParsedHost): boolean {
	if (entry.hostname !== host.hostname) return false;
	if (entry.port === undefined || entry.port === host.port) return true;
	return host.port === undefined && (entry.port === 80 || entry.port === 443);
}

/** Whether `host`, on this connection, is one of the server's own hosts. */
export function isAllowed(allowlist: Allowlist, host: ParsedHost, connection: Connection): boolean {
	const ownPort = connection.localPort !== undefined && (host.port ?? 80) === connection.localPort;
	if (ownPort) {
		if (allowlist.names.has(host.hostname)) return true;
		const local = connection.localAddress;
		if (local !== undefined && addressHostname(local) === host.hostname) return true;
	}
	if (
		connection.remoteAddress !== undefined &&
		isLoopback(connection.remoteAddress) &&
		allowlist.serveHosts.has(serveForm(host))
	) {
		return true;
	}
	return allowlist.allowHosts.some((entry) => matchesAllowHost(entry, host));
}

/**
 * Parse an `--allow-host` value: a host name or address, optionally with a port, and nothing
 * else (no scheme, path or user info).
 */
export function parseAllowHost(
	value: string,
): { kind: "ok"; host: ParsedHost } | { kind: "invalid"; message: string } {
	const host = parseHost(value);
	if (host === undefined) {
		return {
			kind: "invalid",
			message: `invalid --allow-host ${JSON.stringify(value)}; give a host name or address, optionally with :port (for example docs.example.com or docs.example.com:8443)`,
		};
	}
	return { kind: "ok", host };
}
