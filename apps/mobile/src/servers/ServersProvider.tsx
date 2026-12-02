import { pairingKindOf } from "@mdxserve/shared/auth-mode";
import type { ServerInfo } from "@mdxserve/shared/server-info";
import {
	createContext,
	use,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
	type ReactNode,
} from "react";
import { checkCandidate, type ConfirmedCandidate } from "./candidate";
import type { Probe } from "./connection";
import { normaliseOrigin } from "./origin";
import { serverSessions } from "./sessions";
import { endSessionAt } from "./end-session";
import {
	addServer,
	markPaired as markPairedIn,
	orderedAddresses,
	loadServers,
	recordReached as recordReachedIn,
	removeServer,
	renameServer,
	saveServers,
	type SavedServer,
} from "./store";
import type { KeyValueStorage } from "./storage";
import { SAMPLE_ORIGIN, isSampleServer } from "../sample-server/identity";
import { forgetSampleServer, sampleServerInfo } from "../sample-server/lifecycle";

export type AddResult =
	| { kind: "added"; server: SavedServer }
	/** The address reached a server already in the list; it was added to that server. */
	| { kind: "merged"; server: SavedServer }
	/**
	 * The server is in auth mode `open`: it is saved only once this phone paired with it, so
	 * nothing was added; the caller opens `pair-open` with `check`.
	 */
	| { kind: "pair-open"; check: ConfirmedCandidate }
	| { kind: "error"; message: string };

interface ServersApi {
	/** False until the stored list has been read. */
	loaded: boolean;
	servers: SavedServer[];
	/** Why the stored list could not be read, or the last save failed. */
	problem: string | undefined;
	/** True while a change is being written to storage. */
	saving: boolean;
	/** How many times a failed write has put the list back; a form starts again when it grows. */
	revertCount: number;
	probe: Probe;
	/** Ask what the typed address is, and add it (C1, C2, C5). */
	addByAddress(input: string): Promise<AddResult>;
	/** Save a found server the reader tapped Add on, once `checkCandidate` confirmed it (I1). */
	addConfirmed(check: ConfirmedCandidate): AddResult;
	/** Save a server just paired with, marked paired, once the list is written to storage. */
	addPaired(check: ConfirmedCandidate): Promise<AddResult>;
	/**
	 * Add the sample server, which needs no check and no pairing: nothing leaves the phone. A
	 * second add merges into the first, so the list holds one (S10). Settles once it is saved.
	 */
	addSample(): Promise<AddResult>;
	rename(id: string, label: string): void;
	/**
	 * Remove the server, and end and forget this phone's session with it; for the sample server,
	 * delete what it keeps on this phone (S23).
	 */
	remove(id: string): void;
	recordReached(info: ServerInfo, origin: string): void;
}

const ServersContext = createContext<ServersApi | null>(null);

export function useServers(): ServersApi {
	const api = use(ServersContext);
	if (api === null) throw new Error("useServers needs a ServersProvider");
	return api;
}

/**
 * Forget the server's session, then tell the server this phone is done with it (best effort,
 * not awaited by anyone).
 */
async function endSessionWith(server: SavedServer): Promise<void> {
	const ordered = { ...server, addresses: orderedAddresses(server) };
	await serverSessions.end(ordered, endSessionAt);
}

/**
 * The reader's servers, read from `storage` once and written back after every change. Writes
 * run one at a time and each writes the latest list, so a quick second change cannot be lost
 * behind a slower first one. A failed write puts the list back to what storage last accepted
 * and says why, so the screen never shows a change a restart would lose.
 */
export function ServersProvider({
	storage,
	probe,
	children,
}: {
	storage: KeyValueStorage;
	probe: Probe;
	children: ReactNode;
}) {
	const [servers, setServers] = useState<SavedServer[]>([]);
	const [loaded, setLoaded] = useState(false);
	const [problem, setProblem] = useState<string | undefined>();
	const [pendingWrites, setPendingWrites] = useState(0);
	const [revertCount, setRevertCount] = useState(0);
	const latest = useRef<SavedServer[]>([]);
	/** The list as storage last accepted it. */
	const saved = useRef<SavedServer[]>([]);
	const writing = useRef<Promise<void>>(Promise.resolve());
	/** How many changes were made, and the ones whose write has not settled yet. */
	const changes = useRef(0);
	const waiting = useRef<
		Array<{ generation: number; resolve: (failure: string | undefined) => void }>
	>([]);
	const hasLoaded = useRef(false);

	useEffect(() => {
		let cancelled = false;
		void loadServers(storage)
			.catch((error: unknown) => ({
				kind: "corrupt" as const,
				servers: [],
				message: `The saved servers could not be read: ${String(error)}`,
			}))
			.then((result) => {
				if (cancelled) return;
				latest.current = result.servers;
				saved.current = result.servers;
				hasLoaded.current = true;
				setServers(result.servers);
				setProblem(result.kind === "corrupt" ? result.message : undefined);
				setLoaded(true);
			});
		return () => {
			cancelled = true;
		};
	}, [storage]);

	/**
	 * Apply a change and queue its write. The promise settles once the change's fate is known:
	 * undefined when a write that carries it is saved, or why not when it was put back. A failed
	 * write with a newer change queued settles nothing yet, since that write carries this change too.
	 */
	const change = useCallback(
		(next: (current: SavedServer[]) => SavedServer[]): Promise<string | undefined> => {
			latest.current = next(latest.current);
			const generation = ++changes.current;
			setServers(latest.current);
			setPendingWrites((count) => count + 1);
			const settled = new Promise<string | undefined>((resolve) => {
				waiting.current.push({ generation, resolve });
			});
			/** Settle every change up to `upTo`, the newest one the write carried. */
			const settle = (upTo: number, failure: string | undefined) => {
				const [done, rest] = [
					waiting.current.filter((waiter) => waiter.generation <= upTo),
					waiting.current.filter((waiter) => waiter.generation > upTo),
				];
				waiting.current = rest;
				for (const waiter of done) waiter.resolve(failure);
			};
			writing.current = writing.current.then(() => {
				const list = latest.current;
				const carried = changes.current;
				return saveServers(storage, list)
					.then(
						() => {
							saved.current = list;
							setProblem(undefined);
							settle(carried, undefined);
						},
						(error: unknown) => {
							const failure = `The change was not saved on this device: ${String(error)}`;
							setProblem(failure);
							// A newer change is queued: its write carries this one too, so keep both on
							// screen and let it try. Otherwise go back to what storage holds, so the
							// screen never shows a change a restart would lose.
							if (latest.current === list) {
								latest.current = saved.current;
								setServers(saved.current);
								setRevertCount((count) => count + 1);
								settle(carried, failure);
							}
						},
					)
					.finally(() => setPendingWrites((count) => count - 1));
			});
			return settled;
		},
		[storage],
	);

	/** Save a confirmed candidate. Every way of adding a server ends here. */
	const addConfirmed = useCallback(
		(check: ConfirmedCandidate): AddResult => {
			// Before the saved list is read, a change would be overwritten by it.
			if (!hasLoaded.current) {
				return { kind: "error", message: "The saved servers are still being read. Try again." };
			}
			const known = latest.current.some((server) => server.id === check.info.id);
			// A server already saved only gains the address; a new one is saved once it is paired.
			if (!known && pairingKindOf(check.info.auth) === "open") return { kind: "pair-open", check };
			void change((current) => addServer(current, check.info, check.answered, new Date()));
			const server = latest.current.find((candidate) => candidate.id === check.info.id);
			if (!server) return { kind: "error", message: "The server was not added." };
			return { kind: known ? "merged" : "added", server };
		},
		[change],
	);

	const addPaired = useCallback(
		async (check: ConfirmedCandidate): Promise<AddResult> => {
			if (!hasLoaded.current) {
				return { kind: "error", message: "The saved servers are still being read. Try again." };
			}
			const known = latest.current.some((server) => server.id === check.info.id);
			const failure = await change((current) =>
				markPairedIn(
					addServer(current, check.info, check.answered, new Date()),
					check.info.id,
					new Date(),
				),
			);
			if (failure !== undefined) return { kind: "error", message: failure };
			const server = latest.current.find((candidate) => candidate.id === check.info.id);
			if (!server) return { kind: "error", message: "The server was not added." };
			return { kind: known ? "merged" : "added", server };
		},
		[change],
	);

	const addSample = useCallback(async (): Promise<AddResult> => {
		if (!hasLoaded.current) {
			return { kind: "error", message: "The saved servers are still being read. Try again." };
		}
		const info = sampleServerInfo();
		const known = latest.current.some((server) => server.id === info.id);
		const failure = await change((current) =>
			addServer(current, info, [{ url: SAMPLE_ORIGIN, source: "sample" }], new Date()),
		);
		if (failure !== undefined) return { kind: "error", message: failure };
		const server = latest.current.find((candidate) => candidate.id === info.id);
		if (!server) return { kind: "error", message: "The server was not added." };
		return { kind: known ? "merged" : "added", server };
	}, [change]);

	const addByAddress = useCallback(
		async (input: string): Promise<AddResult> => {
			const origin = normaliseOrigin(input);
			if (origin.kind !== "ok") return origin;
			const check = await checkCandidate(
				{ origins: [{ url: origin.origin, source: "manual" }], expectedId: undefined },
				probe,
			);
			if (check.kind === "confirmed") return addConfirmed(check);
			if (check.kind === "different") {
				return { kind: "error", message: `${origin.origin} answered as a different server.` };
			}
			return {
				kind: "error",
				message: `No mdxserve server answered at ${origin.origin}: ${check.causes[0]?.cause ?? "no answer"}`,
			};
		},
		[addConfirmed, probe],
	);

	const api = useMemo<ServersApi>(
		() => ({
			loaded,
			servers,
			problem,
			saving: pendingWrites > 0,
			revertCount,
			probe,
			addByAddress,
			addConfirmed,
			addPaired,
			addSample,
			rename: (id, label) => void change((current) => renameServer(current, id, label)),
			remove: (id) => {
				const server = latest.current.find((candidate) => candidate.id === id);
				// The pairing ends only once the removal is saved: a list put back keeps its session.
				void change((current) => removeServer(current, id)).then((failure) => {
					if (failure !== undefined || !server) return;
					if (isSampleServer(server)) return forgetSampleServer();
					return endSessionWith(server);
				});
			},
			recordReached: (info, origin) =>
				void change((current) => recordReachedIn(current, info, origin, new Date())),
		}),
		[
			loaded,
			servers,
			problem,
			pendingWrites,
			revertCount,
			probe,
			addByAddress,
			addConfirmed,
			addPaired,
			addSample,
			change,
		],
	);

	return <ServersContext value={api}>{children}</ServersContext>;
}
