import { advertHostname, advertTxtSchema, type AdvertTxt } from "@mdxserve/shared/discovery";
import type { ServerInfo } from "@mdxserve/shared/server-info";
import type { Candidate, CandidateCheck, ConfirmedCandidate } from "../servers/candidate";
import type { SourcedOrigin } from "../servers/store";
import type { TailnetDevice } from "../tailscale/api";

/**
 * Servers the app found without the reader typing anything: from a local network advert
 * (Bonjour) or from the devices of the reader's tailnet (the Tailscale API). A found server is
 * a candidate like any other: nothing about it is trusted until `checkCandidate` confirms it,
 * and it is added only when the reader taps Add. Found servers are never stored.
 */

type FoundVia = "network" | "tailnet";

export interface FoundCandidate extends Candidate {
	/** `id:<server id>` for an advert, `tailnet:<MagicDNS name>` for a tailnet device. */
	key: string;
	via: FoundVia;
	/** What the source called it: the advert's instance name, or the device's machine name. */
	claimedName: string;
}

/** One service the Bonjour browser reported: its instance name and TXT record. */
export interface BonjourService {
	name: string;
	txt: Readonly<Record<string, string>>;
}

/** The only port a tailnet machine is asked on: `tailscale serve --https=4040`, as mdxserve suggests. */
const TAILNET_PORT = 4040;
/** At most this many tailnet machines are asked whether they run mdxserve. */
const MAX_TAILNET_DEVICES = 64;
/** A device the control server last saw longer ago than this is taken to be off. */
const RECENTLY_SEEN_MS = 10 * 60 * 1000;
/** Devices that do not run mdxserve servers. */
const CLIENT_ONLY_OS = new Set(["ios", "android", "tvos"]);

function isPrivateIPv4(host: string): boolean {
	const parts = host.split(".").map((part) => Number(part));
	if (
		parts.length !== 4 ||
		parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)
	) {
		return false;
	}
	const [first = 0, second = 0] = parts;
	return (
		first === 10 ||
		(first === 172 && second >= 16 && second <= 31) ||
		(first === 192 && second === 168) ||
		(first === 169 && second === 254)
	);
}

/**
 * An advert's `lan` origin is kept only as `http://` to the server's own advertised name
 * (`mdxserve-<id8>.local`) or a private IPv4 address, and its `ts` origin only as `https://` to
 * a `.ts.net` name: a hostile advert cannot make the phone ask some other host (threat 4).
 * @internal Exported for its tests.
 */
export function advertOrigin(
	url: AdvertTxt["lan" | "ts"],
	kind: "lan" | "ts",
	serverId: string,
): string | undefined {
	if (url === undefined || !URL.canParse(url)) return undefined;
	const parsed = new URL(url);
	if (parsed.username !== "" || parsed.password !== "") return undefined;
	const host = parsed.hostname.toLowerCase();
	if (kind === "lan") {
		const allowed = host === `${advertHostname(serverId)}.local` || isPrivateIPv4(host);
		return parsed.protocol === "http:" && allowed ? parsed.origin : undefined;
	}
	return parsed.protocol === "https:" && host.endsWith(".ts.net") ? parsed.origin : undefined;
}

/**
 * The candidate an advert names, or undefined when its record is not ours or names no usable origin.
 * @internal Exported for its tests.
 */
export function candidateFromAdvert(service: BonjourService): FoundCandidate | undefined {
	const txt = advertTxtSchema.safeParse(service.txt);
	if (!txt.success) return undefined;
	const origins: SourcedOrigin[] = [];
	const lan = advertOrigin(txt.data.lan, "lan", txt.data.id);
	const ts = advertOrigin(txt.data.ts, "ts", txt.data.id);
	if (lan !== undefined) origins.push({ url: lan, source: "bonjour-lan" });
	if (ts !== undefined) origins.push({ url: ts, source: "bonjour-tailnet" });
	if (origins.length === 0) return undefined;
	return {
		key: `id:${txt.data.id}`,
		via: "network",
		claimedName: service.name,
		origins,
		expectedId: txt.data.id,
	};
}

/**
 * The adverts as candidates, one per server id: the browser reports a service once per
 * interface, and two adverts naming one id are one server.
 */
export function candidatesFromAdverts(services: readonly BonjourService[]): FoundCandidate[] {
	const byKey = new Map<string, FoundCandidate>();
	for (const service of services) {
		const candidate = candidateFromAdvert(service);
		if (candidate === undefined) continue;
		const known = byKey.get(candidate.key);
		if (known === undefined) {
			byKey.set(candidate.key, candidate);
			continue;
		}
		const urls = new Set(known.origins.map((origin) => origin.url));
		byKey.set(candidate.key, {
			...known,
			origins: [...known.origins, ...candidate.origins.filter((origin) => !urls.has(origin.url))],
		});
	}
	return [...byKey.values()];
}

function mayRunServer(device: TailnetDevice, now: Date): boolean {
	if (device.authorized === false) return false;
	if (CLIENT_ONLY_OS.has((device.os ?? "").toLowerCase())) return false;
	if (device.connectedToControl === true) return true;
	if (device.lastSeen !== undefined) {
		const seen = Date.parse(device.lastSeen);
		return Number.isFinite(seen) && now.getTime() - seen <= RECENTLY_SEEN_MS;
	}
	return device.connectedToControl === undefined;
}

/**
 * The tailnet's devices as candidates: each machine that is online and not a phone, tablet or
 * TV, asked at `https://<MagicDNS name>:4040` only, never by its 100.x address. At most 64.
 */
export function candidatesFromDevices(
	devices: readonly TailnetDevice[],
	now: Date,
): FoundCandidate[] {
	const byName = new Map<string, FoundCandidate>();
	for (const device of devices) {
		const name = device.name.toLowerCase().replace(/\.$/, "");
		if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.ts\.net$/.test(name) || !mayRunServer(device, now)) continue;
		if (byName.has(name) || byName.size >= MAX_TAILNET_DEVICES) continue;
		byName.set(name, {
			key: `tailnet:${name}`,
			via: "tailnet",
			claimedName: device.hostname ?? name.split(".")[0] ?? name,
			origins: [{ url: `https://${name}:${TAILNET_PORT}`, source: "tailnet-peer" }],
			expectedId: undefined,
		});
	}
	return [...byName.values()];
}

type FoundStatus =
	/** Confirmed and not saved: Add saves `check`. */
	| { kind: "addable"; check: ConfirmedCandidate }
	/** Confirmed, and a server with this id is already saved. */
	| { kind: "added" }
	/** An address answered as another server than the advert named. */
	| { kind: "different" }
	/** No address answered. `tailscale` when every address is a tailnet one. */
	| { kind: "unreachable"; tailscale: boolean };

export interface FoundRow {
	key: string;
	name: string;
	/** The host the row would be reached at, without the port. */
	host: string;
	permissions: ServerInfo["permissions"] | undefined;
	status: FoundStatus;
}

export interface FoundRows {
	network: FoundRow[];
	tailnet: FoundRow[];
}

function hostOf(url: string | undefined): string {
	return url === undefined || !URL.canParse(url) ? "" : new URL(url).hostname;
}

function rowFor(
	candidate: FoundCandidate,
	check: CandidateCheck,
	savedIds: ReadonlySet<string>,
): FoundRow {
	if (check.kind === "confirmed") {
		return {
			key: `id:${check.info.id}`,
			name: check.info.name,
			host: hostOf(check.answered[0]?.url),
			permissions: check.info.permissions,
			status: savedIds.has(check.info.id) ? { kind: "added" } : { kind: "addable", check },
		};
	}
	return {
		key: candidate.key,
		name: candidate.claimedName,
		host: hostOf(candidate.origins[0]?.url),
		permissions: undefined,
		status:
			check.kind === "different"
				? { kind: "different" }
				: {
						kind: "unreachable",
						tailscale: candidate.origins.every((origin) => hostOf(origin.url).endsWith(".ts.net")),
					},
	};
}

/**
 * The rows the Add a server screen shows, one per server (I3). A candidate still being checked
 * is not shown. On the network every checked advert gets a row, so a server the phone cannot
 * reach still says why; on the tailnet only confirmed servers do, since most machines there do
 * not run mdxserve. A server found both ways is shown under the network only, and two
 * candidates that answered with one id are one row. A row whose id is saved is "Added".
 */
export function foundRows(
	candidates: readonly FoundCandidate[],
	checks: ReadonlyMap<string, CandidateCheck>,
	savedIds: ReadonlySet<string>,
): FoundRows {
	const network: FoundRow[] = [];
	const tailnet: FoundRow[] = [];
	const ordered = [
		...candidates.filter((candidate) => candidate.via === "network"),
		...candidates.filter((candidate) => candidate.via === "tailnet"),
	];
	const checked = ordered.flatMap((candidate) => {
		const check = checks.get(candidate.key);
		if (check === undefined) return [];
		if (candidate.via === "tailnet" && check.kind !== "confirmed") return [];
		return [{ candidate, row: rowFor(candidate, check, savedIds) }];
	});
	// A server some address confirmed wins over an advert of it that did not answer.
	const isConfirmed = (row: FoundRow) =>
		row.status.kind === "addable" || row.status.kind === "added";
	const confirmedKeys = new Set(
		checked.filter(({ row }) => isConfirmed(row)).map(({ row }) => row.key),
	);
	const shown = new Set<string>();
	for (const { candidate, row } of checked) {
		if (shown.has(row.key) || (!isConfirmed(row) && confirmedKeys.has(row.key))) continue;
		shown.add(row.key);
		(candidate.via === "network" ? network : tailnet).push(row);
	}
	return { network, tailnet };
}
