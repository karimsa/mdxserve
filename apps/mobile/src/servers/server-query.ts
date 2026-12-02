import { pairingKindOf } from "@mdxserve/shared/auth-mode";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import type { Connection } from "./connection";
import { liveUpdatesFor } from "./live-update";
import { holdsSession, unpairedWords } from "./pairing-kind";
import { useServers } from "./ServersProvider";
import type { SavedServer } from "./store";
import { connectionOptions } from "./use-connection";
import { serverSessions } from "./sessions";
import { apiClientFor } from "./transport";
import { isSampleServer } from "../sample-server/identity";

type ApiClient = ReturnType<typeof apiClientFor>;

/** One client per origin, kept for the life of the app. */
const clients = new Map<string, ApiClient>();

function clientFor(origin: string): ApiClient {
	let client = clients.get(origin);
	if (!client) {
		client = apiClientFor(origin);
		clients.set(origin, client);
	}
	return client;
}

function needsPairingWords(server: SavedServer): string {
	const name = server.label ?? server.name;
	if (pairingKindOf(server.auth) === "open") {
		return server.pairedAt === undefined ? `Pairing with ${name}…` : unpairedWords(name);
	}
	return server.pairedAt === undefined
		? `Pair at your computer: on ${name}, run mdxserve pair and scan the code it shows.`
		: `Pair again at your computer: on ${name}, run mdxserve pair and scan the code it shows.`;
}

/**
 * A server that pairs (auth mode `code` or `open`) this phone holds no session with, as a query
 * error: it was never paired, or its pairing ended. `NeedsPairing` shows it.
 */
export class NeedsPairingError extends Error {
	constructor(readonly server: SavedServer) {
		super(needsPairingWords(server));
		this.name = "NeedsPairingError";
	}
}

/** A server none of whose addresses answered with its id, as a query error. */
export class UnreachableServerError extends Error {
	constructor(readonly connection: Exclude<Connection, { kind: "reachable" }>) {
		super(
			connection.kind === "changed"
				? `${new URL(connection.origins[0]).host} is now a different server`
				: "Unreachable",
		);
		this.name = "UnreachableServerError";
	}
}

/**
 * The client for the address that reaches `server` now, from its connection check; fails with
 * `UnreachableServerError` when none does, and with `NeedsPairingError` when the server needs
 * pairing and this phone holds no session with it. The server's live update socket opens the first time
 * a request reaches it.
 */
export function useServerClient() {
	const queryClient = useQueryClient();
	const { probe, recordReached } = useServers();
	return useCallback(
		async (server: SavedServer): Promise<ApiClient> => {
			const connection = await queryClient.fetchQuery(
				connectionOptions(server, probe, recordReached),
			);
			if (connection.kind !== "reachable") throw new UnreachableServerError(connection);
			if (!holdsSession(connection.info)) {
				liveUpdatesFor(server, connection.origin, queryClient);
				return clientFor(connection.origin);
			}
			if (!(await serverSessions.has(server.id))) {
				// The mode the server just reported, not the saved one: a server saved as `none`
				// that now says `open` pairs on its own.
				throw new NeedsPairingError({ ...server, auth: connection.info.auth });
			}
			liveUpdatesFor(server, connection.origin, queryClient);
			// Every request carries the session's auth token, refreshed when it runs out.
			return apiClientFor(connection.origin, {
				fetch: serverSessions.fetchFor(server, connection.origin),
			});
		},
		[queryClient, probe, recordReached],
	);
}

/**
 * Query options for one procedure on one server, keyed `[serverId, procedure, input]`. The
 * request goes to the address the server's connection check found; a server that is not
 * reachable fails the query with `UnreachableServerError`. The sample server's queries run while
 * the phone is offline, since they never leave it (S5).
 */
export function useServerQueryOptions() {
	const clientOf = useServerClient();
	return useCallback(
		<Input, Result>(
			server: SavedServer,
			procedure: string,
			input: Input,
			call: (client: ApiClient, input: Input) => Promise<Result>,
		) => ({
			queryKey: [server.id, procedure, input] as const,
			queryFn: async (): Promise<Result> => call(await clientOf(server), input),
			retry: false,
			...(isSampleServer(server) ? { networkMode: "always" as const } : {}),
		}),
		[clientOf],
	);
}
