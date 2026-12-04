import { createLiveUpdates, type LiveUpdateClient } from "@mdxserve/client/live-update";
import type { QueryClient } from "@tanstack/react-query";
import { AppState } from "react-native";
import { serverSessions } from "./sessions";
import { holdsSession } from "./pairing-kind";
import type { SavedServer } from "./store";
import { liveUpdateAllowed } from "./transport";

interface LiveServer {
	origin: string;
	client: LiveUpdateClient;
	unsubscribe(): void;
}

type OpenRequestHandler = (serverId: string, path: string) => Promise<"opened" | "asked">;

/** Shows a document an open request names; the root layout installs it (open-request.ts). */
let openRequestHandler: OpenRequestHandler | null = null;

export function setOpenRequestHandler(handler: OpenRequestHandler | null): void {
	openRequestHandler = handler;
}

/** Listens for the app coming to the foreground, once for every socket. */
let foregroundListener: { remove(): void } | null = null;

function reportFocusOnForeground(): void {
	if (foregroundListener) return;
	foregroundListener = AppState.addEventListener("change", (state) => {
		if (state !== "active") return;
		for (const { client } of live.values()) client.reportFocus();
	});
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
		void queryClient.invalidateQueries({ queryKey: [serverId, "getApiExplorer"] });
		void queryClient.invalidateQueries({ queryKey: [serverId, "getFolderListing"] });
		void queryClient.invalidateQueries({ queryKey: [serverId, "listRoots"] });
	}
	reportFocusOnForeground();
	// For a server that pairs the handshake carries the session's auth token; a refused one refreshes.
	// Each connect says whether the app is in front, which is what picks the connection an open request goes to.
	const isFocused = () => AppState.currentState === "active";
	const client = createLiveUpdates(
		origin,
		paired
			? {
					auth: () => serverSessions.token(server, origin),
					onUnauthorized: () => serverSessions.refresh(server, origin),
					isFocused,
				}
			: { isFocused },
	);
	// With no handler installed (the root layout is not mounted) nothing can be shown, so the
	// request goes unanswered and the server reports that the device did not answer.
	const offOpenRequest = client.onOpenRequest((path) =>
		openRequestHandler
			? openRequestHandler(serverId, path)
			: Promise.reject(new Error("the app cannot show documents yet")),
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
		void queryClient.invalidateQueries({ queryKey: [serverId, "getApiExplorer"] });
	});
	live.set(serverId, {
		origin,
		client,
		unsubscribe() {
			offListing();
			offRoots();
			offOpenRequest();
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
