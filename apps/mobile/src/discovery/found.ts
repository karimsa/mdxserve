import { advertHostname, advertTxtSchema, type AdvertTxt } from "@mdxserve/shared/discovery";
import { pairingKindOf } from "@mdxserve/shared/auth-mode";
import { isPlainHttp } from "../servers/plain-http";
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
	/** The server pairs with a code (auth mode `code`): it is paired at its computer, not added (Pair instead of Add). */
	needsPairing: boolean;
	/** The address it answered at is plain HTTP to another machine (A5). */
	insecure: boolean;
	/**
	 * Confirmed before, and its latest check did not get through (a network that dropped): it
	 * is shown as it was until a new answer arrives. Add checks it again before saving.
	 */
	stale: boolean;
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
	stale: boolean,
): FoundRow {
	if (check.kind === "confirmed") {
		return {
			stale,
			key: `id:${check.info.id}`,
			name: check.info.name,
			host: hostOf(check.answered[0]?.url),
			permissions: check.info.permissions,
			status: savedIds.has(check.info.id) ? { kind: "added" } : { kind: "addable", check },
			needsPairing: pairingKindOf(check.info.auth) === "code",
			insecure: isPlainHttp(check.answered[0]?.url),
		};
	}
	return {
		key: candidate.key,
		name: candidate.claimedName,
		host: hostOf(candidate.origins[0]?.url),
		permissions: undefined,
		stale: false,
		needsPairing: false,
		insecure: isPlainHttp(candidate.origins[0]?.url),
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
 * The checks to show, given the latest ones: a server a source confirmed keeps its confirmed
 * result while it is checked again and when a re-check does not get through (a slow answer
 * over the tailnet), for as long as its source still lists it, until an address answers as
 * another server. `remembered` carries the
 * confirmed results from one render to the next; a server its source dropped is forgotten.
 */
export function stableChecks(
	candidates: readonly FoundCandidate[],
	latest: ReadonlyMap<string, CandidateCheck>,
	remembered: ReadonlyMap<string, ConfirmedCandidate>,
): {
	checks: Map<string, CandidateCheck>;
	remembered: Map<string, ConfirmedCandidate>;
	/** The candidates shown from what was remembered, because their latest check did not confirm. */
	stale: Set<string>;
} {
	const checks = new Map<string, CandidateCheck>();
	const kept = new Map<string, ConfirmedCandidate>();
	const stale = new Set<string>();
	for (const candidate of candidates) {
		const check = latest.get(candidate.key);
		// An answer is news, not a hiccup: another server there, or every address saying it is not
		// mdxserve, replaces what was remembered. Only a check that got no answer keeps it.
		const answeredNo =
			check?.kind === "different" ||
			(check?.kind === "unreachable" &&
				check.causes.length > 0 &&
				check.causes.every((cause) => cause.answered === true));
		const confirmed =
			check?.kind === "confirmed" ? check : answeredNo ? undefined : remembered.get(candidate.key);
		if (confirmed !== undefined) {
			kept.set(candidate.key, confirmed);
			checks.set(candidate.key, confirmed);
			if (check?.kind !== "confirmed") stale.add(candidate.key);
		} else if (check !== undefined) {
			checks.set(candidate.key, check);
		}
	}
	return { checks, remembered: kept, stale };
}

/** How long to wait before asking a found server that did not answer again. */
const RECHECK_MS = 30_000;

/**
 * When to check a found server again while the screen stays open: one that did not answer, or
 * answered as another server, every 30 seconds (it may start later); a confirmed one never,
 * and one still being checked not yet.
 */
export function recheckAfter(check: CandidateCheck | undefined): number | false {
	return check === undefined || check.kind === "confirmed" ? false : RECHECK_MS;
}

/**
 * The rows the Add a server screen shows. Each section lists what its own source found, on its
 * own: a server found both on the network and on the tailnet is a row in each, and adding from
 * either adds it once (the store merges by id), after which both say "Added". Within a section
 * a server is one row. A candidate still being checked is not shown. On the network every
 * checked advert gets a row, so a server the phone cannot reach still says why; on the tailnet
 * only confirmed servers do, since most machines there do not run mdxserve.
 */
export function foundRows(
	candidates: readonly FoundCandidate[],
	checks: ReadonlyMap<string, CandidateCheck>,
	savedIds: ReadonlySet<string>,
	stale: ReadonlySet<string> = new Set(),
): FoundRows {
	const section = (via: FoundVia): FoundRow[] => {
		const rows = candidates.flatMap((candidate) => {
			if (candidate.via !== via) return [];
			const check = checks.get(candidate.key);
			if (check === undefined || (via === "tailnet" && check.kind !== "confirmed")) return [];
			return [rowFor(candidate, check, savedIds, stale.has(candidate.key))];
		});
		const confirmedKeys = new Set(rows.filter(isConfirmed).map((row) => row.key));
		const shown = new Set<string>();
		return rows
			.filter((row) => {
				if (shown.has(row.key) || (!isConfirmed(row) && confirmedKeys.has(row.key))) return false;
				shown.add(row.key);
				return true;
			})
			.sort(byNameThenKey);
	};
	return { network: section("network"), tailnet: section("tailnet") };
}

/**
 * One order whatever the arrival: by name, ignoring case and accents, then by key (the server's
 * id), then by host, so two servers with one name never swap. No grouping by status, so a row
 * stays where it appeared when its check completes.
 */
function byNameThenKey(left: FoundRow, right: FoundRow): number {
	return (
		left.name.localeCompare(right.name, undefined, { sensitivity: "base" }) ||
		(left.key < right.key ? -1 : left.key > right.key ? 1 : 0) ||
		(left.host < right.host ? -1 : left.host > right.host ? 1 : 0)
	);
}

function isConfirmed(row: FoundRow): boolean {
	return row.status.kind === "addable" || row.status.kind === "added";
}
