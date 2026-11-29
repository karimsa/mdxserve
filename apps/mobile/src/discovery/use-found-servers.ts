import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef } from "react";
import type { BonjourBrowserNative } from "../../modules/bonjour-browser";
import { checkCandidate, type CandidateCheck, type ConfirmedCandidate } from "../servers/candidate";
import { useServers, type AddResult } from "../servers/ServersProvider";
import type { TailnetDevice } from "../tailscale/api";
import { useTailscale } from "../tailscale/TailscaleProvider";
import { useBonjour, type BonjourState } from "./bonjour";
import {
	candidatesFromAdverts,
	candidatesFromDevices,
	foundRows,
	recheckAfter,
	stableChecks,
	type FoundCandidate,
	type FoundRow,
} from "./found";
import { limitConcurrency, type CancellableProbe } from "./limit";

/** At most this many `getServerInfo` checks of found servers run at once. */
const CHECKS_AT_ONCE = 6;
/** A device list or a check is asked for again after this long. */
const FRESH_MS = 60_000;

export type NetworkSection =
	| { kind: "unavailable" }
	| { kind: "denied" }
	| { kind: "failed"; message: string }
	/** `looking` while browsing; the rows found so far. */
	| { kind: "ok"; looking: boolean; rows: FoundRow[] };

export type TailnetSection =
	/** No API key: "Tailscale is not connected". */
	| { kind: "not-connected" }
	/** Tailscale refused the saved key. */
	| { kind: "rejected" }
	| { kind: "busy" }
	| { kind: "failed"; message: string }
	/**
	 * `looking` while the device list or a check is on its way. `asked` is how many machines
	 * were asked; with none confirmed, the phone may be off the tailnet.
	 */
	| { kind: "ok"; looking: boolean; rows: FoundRow[]; asked: number };

export interface FoundServers {
	network: NetworkSection;
	tailnet: TailnetSection;
	/**
	 * Save a row's server; only a confirmed row can be added, and it is asked again first, so a
	 * row kept from before the network dropped is never saved unreached.
	 */
	add(row: FoundRow): Promise<AddResult>;
	/** How many rows can be added and were confirmed at or after `since` (not kept from before). */
	confirmedSince(since: number): number;
}

function networkSection(state: BonjourState, rows: FoundRow[]): NetworkSection {
	switch (state.kind) {
		case "unavailable":
		case "denied":
			return { kind: state.kind };
		case "failed":
			return state;
		case "idle":
			return { kind: "ok", looking: false, rows };
		case "browsing":
			return { kind: "ok", looking: true, rows };
	}
}

/**
 * What the Add a server screen lists: servers on this network (Bonjour) and on the reader's
 * tailnet (the Tailscale API), each confirmed with `getServerInfo` before it can be added,
 * merged with the saved servers (a saved one is "Added"). Browsing, listing and checking run
 * only while `active` (the screen is focused and the app in the foreground).
 */
export function useFoundServers(
	active: boolean,
	bonjourNative?: BonjourBrowserNative | null,
): FoundServers {
	const { loaded, servers, probe, addConfirmed } = useServers();
	const queryClient = useQueryClient();
	const tailscale = useTailscale();
	const bonjour = useBonjour(active, bonjourNative);
	const limitedProbe = useMemo<CancellableProbe>(
		() => limitConcurrency(probe, CHECKS_AT_ONCE),
		[probe],
	);
	// Leaving the screen calls off the checks still waiting for a turn; a cancelled check keeps
	// no result, so it runs again when the screen comes back.
	useEffect(() => {
		if (!active) void queryClient.cancelQueries({ queryKey: ["found-check"] });
	}, [active, queryClient]);

	const devices = useQuery({
		queryKey: ["tailnet-devices", tailscale.generation],
		queryFn: () => tailscale.listDevices(),
		enabled: active && tailscale.status.kind === "connected",
		staleTime: FRESH_MS,
		// Asked again every minute while the screen is open, so a machine that joins shows up.
		refetchInterval: (query) => {
			const data = query.state.data;
			return data?.kind === "busy" ? data.retryAfterSeconds * 1000 : FRESH_MS;
		},
	});

	const networkCandidates = useMemo(
		() =>
			bonjour.kind === "browsing" || bonjour.kind === "idle"
				? candidatesFromAdverts(bonjour.services)
				: [],
		[bonjour],
	);
	// The last device list that arrived: a refresh that fails or is told to wait keeps it.
	const lastDevices = useRef<TailnetDevice[] | undefined>(undefined);
	if (devices.data?.kind === "ok") lastDevices.current = devices.data.devices;
	if (tailscale.status.kind !== "connected") lastDevices.current = undefined;
	const deviceList = lastDevices.current;
	const tailnetCandidates = useMemo(
		() => (deviceList === undefined ? [] : candidatesFromDevices(deviceList, new Date())),
		[deviceList],
	);
	const candidates = useMemo<FoundCandidate[]>(
		() => [
			...networkCandidates,
			...(tailscale.status.kind === "connected" ? tailnetCandidates : []),
		],
		[networkCandidates, tailnetCandidates, tailscale.status.kind],
	);

	const checks = useQueries({
		queries: candidates.map((candidate) => ({
			queryKey: [
				"found-check",
				candidate.key,
				candidate.expectedId ?? "",
				...candidate.origins.map((origin) => origin.url),
			],
			queryFn: ({ signal }: { signal: AbortSignal }) =>
				checkCandidate(candidate, (origin) => limitedProbe(origin, signal)),
			enabled: active,
			staleTime: FRESH_MS,
			refetchInterval: (query: { state: { data: CandidateCheck | undefined } }) =>
				recheckAfter(query.state.data),
		})),
	});
	const latest = new Map<string, CandidateCheck>();
	candidates.forEach((candidate, index) => {
		const data = checks[index]?.data;
		if (data !== undefined) latest.set(candidate.key, data);
	});
	// A confirmed server stays listed while it is checked again, so rows do not flicker.
	const remembered = useRef(new Map<string, ConfirmedCandidate>());
	const stable = stableChecks(candidates, latest, remembered.current);
	remembered.current = stable.remembered;
	const checked = stable.checks;
	const savedIds = new Set(servers.map((server) => server.id));
	// Until the saved list is read, nothing can say "Added" or be added.
	const rows = loaded
		? foundRows(candidates, checked, savedIds, stable.stale)
		: { network: [], tailnet: [] };
	// When each candidate's latest check answered, to tell a confirmation now from one kept.
	const checkedAt = new Map<string, number>();
	candidates.forEach((candidate, index) => {
		const query = checks[index];
		if (query?.data?.kind === "confirmed")
			checkedAt.set(`id:${query.data.info.id}`, query.dataUpdatedAt);
	});

	const tailnetPending = tailnetCandidates.some((candidate) => !checked.has(candidate.key));
	let tailnet: TailnetSection;
	if (tailscale.status.kind === "none") tailnet = { kind: "not-connected" };
	else if (tailscale.status.kind === "rejected") tailnet = { kind: "rejected" };
	else if (devices.data?.kind === "busy" && rows.tailnet.length === 0) tailnet = { kind: "busy" };
	else if (devices.data?.kind === "failed" && rows.tailnet.length === 0)
		tailnet = { kind: "failed", message: devices.data.message };
	else {
		tailnet = {
			kind: "ok",
			looking: tailscale.status.kind === "loading" || devices.isFetching || tailnetPending,
			rows: rows.tailnet,
			asked: tailnetCandidates.length,
		};
	}

	return {
		network: networkSection(bonjour, rows.network),
		tailnet,
		add: async (row) => {
			if (row.status.kind !== "addable") {
				return { kind: "error", message: "Only a server that answered can be added." };
			}
			const { check } = row.status;
			const again = await checkCandidate(
				{ origins: check.answered, expectedId: check.info.id },
				probe,
			);
			if (again.kind === "confirmed") return addConfirmed(again);
			if (again.kind === "different") {
				return { kind: "error", message: `${row.host} answered as a different server.` };
			}
			const first = again.causes[0];
			return {
				kind: "error",
				message: `No mdxserve server answered at ${first?.origin ?? row.host}: ${first?.cause ?? "no answer"}`,
			};
		},
		confirmedSince: (since) =>
			[...rows.network, ...rows.tailnet].filter(
				(row) =>
					row.status.kind === "addable" && !row.stale && (checkedAt.get(row.key) ?? 0) >= since,
			).length,
	};
}
