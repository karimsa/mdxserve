import { createLiveUpdates, type LiveUpdateClient } from "@mdxserve/client/live-update";
import type { QueryClient } from "@tanstack/react-query";
import { serverSessions } from "./sessions";
import { holdsSession } from "./pairing-kind";
import type { SavedServer } from "./store";
import { liveUpdateAllowed } from "./transport";

interface LiveServer {
	origin: string;
	client: LiveUpdateClient;
	unsubscribe(): void;
}

/** One live update socket per server, for the life of the app, at the address that reached it. */
const live = new Map<string, LiveServer>();

/**
 * The live update socket of `server`, reached at `origin`, with its session when the server pairs. It opens the first time
 * the server is used, and again when the server is reached at another address (the old socket
 * closes, and the server's documents, their comments and listings refetch). Its listing and roots signals refresh that server's folder listings and roots; the
 * document screen listens for its own document's signal. The sample server has no socket: null.
 */
export function liveUpdatesFor(
	server: SavedServer,
	origin: string,
	queryClient: QueryClient,
): LiveUpdateClient | null {
	if (!liveUpdateAllowed(origin)) return null;
	const paired = holdsSession(server);
	const serverId = server.id;
	const current = live.get(serverId);
	if (current?.origin === origin) return current.client;
	if (current) {
		current.unsubscribe();
		current.client.close();
		// The new socket starts with no record of what the old one missed while the address was
		// failing, so whatever this server's documents and listings show may be stale.
		void queryClient.invalidateQueries({ queryKey: [serverId, "getDocument"] });
		void queryClient.invalidateQueries({ queryKey: [serverId, "getDocComments"] });
		void queryClient.invalidateQueries({ queryKey: [serverId, "getFolderListing"] });
		void queryClient.invalidateQueries({ queryKey: [serverId, "listRoots"] });
	}
	// For a server that pairs the handshake carries the session's auth token; a refused one refreshes.
	const client = createLiveUpdates(
		origin,
		paired
			? {
					auth: () => serverSessions.token(server, origin),
					onUnauthorized: () => serverSessions.refresh(server, origin),
				}
			: {},
	);
	const offListing = client.onListingChanged(() => {
		void queryClient.invalidateQueries({ queryKey: [serverId, "getFolderListing"] });
	});
	// A folder that left the server takes its documents with it: read them again, so a reader
	// showing one says it is gone.
	const offRoots = client.onRootsChanged(() => {
		void queryClient.invalidateQueries({ queryKey: [serverId, "listRoots"] });
		void queryClient.invalidateQueries({ queryKey: [serverId, "getDocument"] });
		void queryClient.invalidateQueries({ queryKey: [serverId, "getDocComments"] });
	});
	live.set(serverId, {
		origin,
		client,
		unsubscribe() {
			offListing();
			offRoots();
		},
	});
	return client;
}

/**
 * Close the server's live update socket and forget it, so the next request opens a new one with
 * the session it has then: after its session ended, and after pairing again (the server ends a
 * revoked session's sockets for good).
 */
export function closeLiveUpdates(serverId: string): void {
	const current = live.get(serverId);
	if (!current) return;
	current.unsubscribe();
	current.client.close();
	live.delete(serverId);
}

serverSessions.onEnded(closeLiveUpdates);
