import type { NetworkInterfaceInfo } from "node:os";
import { buildAllowlist, isAllowed, type Allowlist, type Connection } from "./allowlist.js";
import { parseHost, type ParsedHost } from "./host-header.js";

/** What `tailscale serve` and MagicDNS know about this machine (`TailnetHosts`). */
interface TailnetSource {
	current(): ReadonlySet<string>;
	dnsName(): string | undefined;
	/** Detect again unless a detection ran recently; never rejects. */
	refresh(): Promise<void>;
}

export interface HostCheckSources {
	/** `--host` as resolved by `resolveBindPermissions`. */
	bindHost: string;
	/** The address the listener is bound to, once it listens. */
	listenAddress: () => string | undefined;
	interfaces: () => NodeJS.Dict<NetworkInterfaceInfo[]>;
	machineHostname: () => string;
	serverId: string;
	/** Undefined with `--no-tailscale`. */
	tailnet: TailnetSource | undefined;
	allowHosts: readonly ParsedHost[];
	now?: () => number;
}

/** A request as the check sees it: its `Host` header and its socket. */
export interface HostRequest extends Connection {
	host: string | undefined;
}

export type HostCheck =
	| { kind: "allowed" }
	| {
			kind: "refused";
			reason: "missing" | "malformed" | "unknown";
			/** The plain-text body to answer with. */
			message: string;
			/** The line to print on stderr, or undefined when this host was already reported. */
			logLine: string | undefined;
	  };

/** How long the allowlist is used before the interfaces are read again. */
const SNAPSHOT_MS = 10_000;
/** A miss reads the interfaces again only when the allowlist is at least this old. */
const MISS_REBUILD_MS = 1000;
/** How many distinct refused hosts are logged. */
const MAX_REPORTED = 20;

interface Snapshot {
	allowlist: Allowlist;
	builtAt: number;
	serveHosts: ReadonlySet<string>;
	dnsName: string | undefined;
}

function displayHost(value: string): string {
	return JSON.stringify(value.length > 100 ? `${value.slice(0, 100)}…` : value);
}

function refusalMessage(
	reason: "missing" | "malformed" | "unknown",
	host: ParsedHost | undefined,
	raw: string | undefined,
): string {
	if (reason === "missing") return "mdxserve refused this request: it has no Host header.\n";
	if (reason === "malformed" || host === undefined) {
		return `mdxserve refused this request: its Host header ${displayHost(raw ?? "")} is not a host name.\n`;
	}
	return (
		`mdxserve refused this request: ${displayHost(raw ?? host.hostname)} is not one of this server's addresses.\n` +
		`If you reach this server by that name, restart it with --allow-host ${host.hostname.includes(":") ? `[${host.hostname}]` : host.hostname}\n`
	);
}

/**
 * Decides whether a request's `Host` names this server, so a page that rebinds its own DNS name
 * to this machine cannot read from it. One per process, owned by `startServer`. It keeps the
 * allowlist for 10 seconds; a miss reads the interfaces again (at most once a second), and a
 * miss on a `*.ts.net` name asks Tailscale again (`TailnetHosts.refresh`, rate-limited there),
 * so a `tailscale serve` address added after startup is accepted. It also remembers which
 * refused hosts it has reported, so a flood of them prints at most 21 lines.
 */
export class HostCheckService {
	private snapshot: Snapshot | undefined;
	private readonly reported = new Set<string>();
	private capReported = false;
	private readonly now: () => number;

	constructor(private readonly sources: HostCheckSources) {
		this.now = sources.now ?? Date.now;
	}

	private build(): Snapshot {
		const serveHosts = this.sources.tailnet?.current() ?? new Set<string>();
		const dnsName = this.sources.tailnet?.dnsName();
		const snapshot: Snapshot = {
			allowlist: buildAllowlist({
				bindHost: this.sources.bindHost,
				listenAddress: this.sources.listenAddress() ?? this.sources.bindHost,
				interfaces: this.sources.interfaces(),
				machineHostname: this.sources.machineHostname(),
				serverId: this.sources.serverId,
				tailnetDnsName: dnsName,
				serveHosts,
				allowHosts: this.sources.allowHosts,
			}),
			builtAt: this.now(),
			serveHosts,
			dnsName,
		};
		this.snapshot = snapshot;
		return snapshot;
	}

	private current(): Snapshot {
		const snapshot = this.snapshot;
		const tailnet = this.sources.tailnet;
		if (
			snapshot === undefined ||
			this.now() - snapshot.builtAt >= SNAPSHOT_MS ||
			(tailnet !== undefined &&
				(tailnet.current() !== snapshot.serveHosts || tailnet.dnsName() !== snapshot.dnsName))
		) {
			return this.build();
		}
		return snapshot;
	}

	private refuse(
		reason: "missing" | "malformed" | "unknown",
		request: HostRequest,
		host?: ParsedHost,
	): HostCheck {
		const key = request.host ?? "";
		let logLine: string | undefined;
		if (this.reported.has(key)) {
			logLine = undefined;
		} else if (this.reported.size < MAX_REPORTED) {
			this.reported.add(key);
			const from = request.remoteAddress ?? "an unknown address";
			const why = {
				missing: "it has no Host header",
				malformed: "its Host header is not a host name",
				unknown: "it is not one of this server's addresses (--allow-host adds one)",
			}[reason];
			const shown = reason === "missing" ? "a request" : `a request with Host ${displayHost(key)}`;
			logLine = `mdxserve: refused ${shown} from ${from}; ${why}`;
		} else if (!this.capReported) {
			this.capReported = true;
			logLine = `mdxserve: refused requests for ${MAX_REPORTED} different hosts; further ones are not logged`;
		}
		return {
			kind: "refused",
			reason,
			message: refusalMessage(reason, host, request.host),
			logLine,
		};
	}

	/** Whether `request` may be answered. Never rejects. */
	async check(request: HostRequest): Promise<HostCheck> {
		if (request.host === undefined || request.host.trim() === "") {
			return this.refuse("missing", request);
		}
		const host = parseHost(request.host);
		if (host === undefined) return this.refuse("malformed", request);
		if (isAllowed(this.current().allowlist, host, request)) return { kind: "allowed" };

		// The network may have changed since the snapshot (a new DHCP address).
		const snapshot = this.snapshot;
		if (snapshot !== undefined && this.now() - snapshot.builtAt >= MISS_REBUILD_MS) {
			if (isAllowed(this.build().allowlist, host, request)) return { kind: "allowed" };
		}

		// A `tailscale serve` address added after the last detection.
		if (this.sources.tailnet !== undefined && host.hostname.endsWith(".ts.net")) {
			await this.sources.tailnet.refresh();
			if (isAllowed(this.current().allowlist, host, request)) return { kind: "allowed" };
		}
		return this.refuse("unknown", request, host);
	}
}
