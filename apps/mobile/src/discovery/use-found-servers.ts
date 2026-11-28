import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";
import type { BonjourBrowserNative } from "../../modules/bonjour-browser";
import { checkCandidate, type CandidateCheck } from "../servers/candidate";
import { useServers, type AddResult } from "../servers/ServersProvider";
import { useTailscale } from "../tailscale/TailscaleProvider";
import { useBonjour, type BonjourState } from "./bonjour";
import {
	candidatesFromAdverts,
	candidatesFromDevices,
	foundRows,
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
	/** Save a row's server; only a confirmed row can be added. */
	add(row: FoundRow): AddResult;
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
		refetchInterval: (query) => {
			const data = query.state.data;
			return data?.kind === "busy" ? data.retryAfterSeconds * 1000 : false;
		},
	});

	const networkCandidates = useMemo(
		() => (bonjour.kind === "browsing" ? candidatesFromAdverts(bonjour.services) : []),
		[bonjour],
	);
	const tailnetCandidates = useMemo(
		() =>
			devices.data?.kind === "ok" ? candidatesFromDevices(devices.data.devices, new Date()) : [],
		[devices.data],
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
		})),
	});
	const checked = new Map<string, CandidateCheck>();
	candidates.forEach((candidate, index) => {
		const data = checks[index]?.data;
		if (data !== undefined) checked.set(candidate.key, data);
	});
	const savedIds = new Set(servers.map((server) => server.id));
	// Until the saved list is read, nothing can say "Added" or be added.
	const rows = loaded ? foundRows(candidates, checked, savedIds) : { network: [], tailnet: [] };

	const tailnetPending = tailnetCandidates.some((candidate) => !checked.has(candidate.key));
	let tailnet: TailnetSection;
	if (tailscale.status.kind === "none") tailnet = { kind: "not-connected" };
	else if (tailscale.status.kind === "rejected") tailnet = { kind: "rejected" };
	else if (devices.data?.kind === "busy") tailnet = { kind: "busy" };
	else if (devices.data?.kind === "failed")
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
		add: (row) =>
			row.status.kind === "addable"
				? addConfirmed(row.status.check)
				: { kind: "error", message: "Only a server that answered can be added." },
	};
}
