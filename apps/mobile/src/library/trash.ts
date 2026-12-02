import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useRef, useState } from "react";
import { Alert } from "react-native";
import { useServerClient } from "../servers/server-query";
import { displayName, type SavedServer } from "../servers/store";
import { isNetworkError } from "../servers/lifecycle";
import { connectionKey } from "../servers/use-connection";
import { commentsKey } from "../comments/data";
import { isSampleServer } from "../sample-server/identity";

/** The `getFolderListing` result, as far as a trash needs it. */
interface FolderListing {
	entries: Array<{ name: string }>;
}

function codeOf(error: unknown): string | undefined {
	const data = (error as { data?: { code?: unknown } } | null)?.data;
	return typeof data?.code === "string" ? data.code : undefined;
}

/** What a trash came to: gone, or why it is still there. */
type TrashResult = { kind: "ok" } | { kind: "failed"; message: string };

export interface MoveToTrash {
	/** Whether this server takes the write at all: a restricted one refuses every mutation. */
	available: boolean;
	/** The paths whose trash is on its way; their rows are dimmed and offer no second one. */
	pending: ReadonlySet<string>;
	/**
	 * Asks first (the server cannot restore a file), then moves the document at `path` to the
	 * server's system Trash. `label` is the name the row shows.
	 */
	confirm(path: string, name: string, label: string): void;
}

/**
 * Moving a document of the folder `dir` to the Trash (R8), with `moveDocsToTrash`, the
 * procedure the web's folder view calls. The web asks before it trashes, in the same words, and
 * so does this: nothing restores a trashed file but the system Trash on the server's machine.
 * A trashed document's row leaves the listing at once; the listing, the document and every
 * search on the server read again. A failure keeps the row and says why. A call that got no
 * answer, or a `FORBIDDEN` (the server is restricted now), checks the server's connection
 * again, which refreshes the permissions `available` follows.
 */
export function useMoveToTrash(server: SavedServer, dir: string): MoveToTrash {
	const queryClient = useQueryClient();
	const clientOf = useServerClient();
	const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
	// A ref as well as state: a second confirm in the same tick would see stale `pending`.
	const inFlight = useRef(new Set<string>());

	const trash = useCallback(
		async (path: string, name: string): Promise<TrashResult> => {
			const listingKey = [server.id, "getFolderListing", { path: dir }] as const;
			try {
				const client = await clientOf(server);
				const { failed } = await client.moveDocsToTrash.mutate({ paths: [path] });
				const failure = failed.find((entry) => entry.path === path);
				if (failure) {
					// Already gone, or never a file: the listing shows what is there now.
					if (failure.error !== "Not found") return { kind: "failed", message: failure.error };
					void queryClient.invalidateQueries({ queryKey: listingKey });
					return { kind: "failed", message: "It is no longer on the server." };
				}
				queryClient.setQueryData(listingKey, (cached: FolderListing | undefined) =>
					cached
						? { ...cached, entries: cached.entries.filter((entry) => entry.name !== name) }
						: cached,
				);
				void queryClient.invalidateQueries({ queryKey: listingKey });
				void queryClient.invalidateQueries({ queryKey: [server.id, "getDocument", { path }] });
				void queryClient.invalidateQueries({ queryKey: commentsKey(server.id, path) });
				void queryClient.invalidateQueries({ queryKey: [server.id, "searchDocs"] });
				return { kind: "ok" };
			} catch (error) {
				if (codeOf(error) === "FORBIDDEN" || isNetworkError(error))
					void queryClient.invalidateQueries({ queryKey: connectionKey(server.id) });
				return {
					kind: "failed",
					message:
						error instanceof Error && error.message ? error.message : "The server did not answer.",
				};
			}
		},
		[server, dir, clientOf, queryClient],
	);

	const run = useCallback(
		async (path: string, name: string, label: string) => {
			if (inFlight.current.has(path)) return;
			inFlight.current.add(path);
			setPending(new Set(inFlight.current));
			const result = await trash(path, name);
			inFlight.current.delete(path);
			setPending(new Set(inFlight.current));
			if (result.kind === "failed") {
				Alert.alert(`“${label}” was not moved to the Trash`, result.message);
			}
		},
		[trash],
	);

	const confirm = useCallback(
		(path: string, name: string, label: string) => {
			if (inFlight.current.has(path)) return;
			// The sample has no system Trash: a deleted document comes back with Reset.
			const sample = isSampleServer(server);
			Alert.alert(
				sample ? `Delete “${label}”?` : `Move “${label}” to the Trash?`,
				sample
					? "It is removed from the sample server. Reset the sample server to bring it back."
					: `It’ll be moved to the system Trash on ${displayName(server)} — this can be undone from there.`,
				[
					{ text: "Cancel", style: "cancel" },
					{
						text: sample ? "Delete" : "Move to Trash",
						style: "destructive",
						onPress: () => void run(path, name, label),
					},
				],
			);
		},
		[server, run],
	);

	return { available: server.permissions !== "restricted", pending, confirm };
}
