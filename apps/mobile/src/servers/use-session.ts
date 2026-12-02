import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { serverSessions } from "./sessions";
import { holdsSession } from "./pairing-kind";
import type { SavedServer } from "./store";

/** The query key of whether this phone holds a session with a server. */
function sessionKey(serverId: string) {
	return [serverId, "session"] as const;
}

/**
 * Whether this phone holds a session with `server` (one that pairs); undefined until known,
 * and always true for a server that needs no pairing. It follows the session ending.
 */
export function useHasSession(server: SavedServer): boolean | undefined {
	const queryClient = useQueryClient();
	useEffect(
		() =>
			serverSessions.onEnded((serverId) => {
				void queryClient.invalidateQueries({ queryKey: [serverId] });
			}),
		[queryClient],
	);
	const query = useQuery({
		queryKey: sessionKey(server.id),
		queryFn: () => serverSessions.has(server.id),
		enabled: holdsSession(server),
	});
	return holdsSession(server) ? query.data : true;
}

/** How often the token images carry is read again: well inside its hour. */
const IMAGE_TOKEN_MS = 20 * 60_000;
/** How much longer than that the token must still be valid when it is read. */
const IMAGE_TOKEN_MARGIN_MS = 5 * 60_000;

/**
 * The auth token a document's images carry from `origin` (they cannot go through a session's
 * `fetch`), read again every 20 minutes so it never runs out; undefined for a server that needs
 * no pairing.
 */
export function useImageToken(server: SavedServer, origin: string | undefined): string | undefined {
	const query = useQuery({
		queryKey: [server.id, "image-token", origin],
		// Valid for longer than it is kept, so an image loaded at the end of the interval still
		// carries a live token.
		queryFn: async () => {
			if (origin === undefined) return null;
			const token = await serverSessions.token(
				server,
				origin,
				IMAGE_TOKEN_MS + IMAGE_TOKEN_MARGIN_MS,
			);
			if (token !== undefined) return token;
			// No token although the session is held: its refresh could not reach the server. Fail,
			// so the query asks again soon instead of keeping "no token" for 20 minutes.
			if (await serverSessions.has(server.id))
				throw new Error("the session could not be refreshed");
			return null;
		},
		enabled: holdsSession(server) && origin !== undefined,
		staleTime: IMAGE_TOKEN_MS,
		refetchInterval: IMAGE_TOKEN_MS,
	});
	return query.data ?? undefined;
}
