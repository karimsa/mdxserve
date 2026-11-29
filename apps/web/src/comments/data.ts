import type { CellAnchor } from "@mdxserve/shared/cell-anchor";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import type { CommentThread } from "@karimsa/mdxserve/src/comments/schema";
import { createWriteQueue } from "@mdxserve/client/comments/write-queue";
import { queryClient, trpc, trpcClient } from "../api";
import { pushToast } from "../ui/Toast";
import { markSelfWrite } from "./self-writes";

const NO_THREADS: CommentThread[] = [];

/** The doc's threads, from the same query the router's `doc-changed` handler invalidates. */
export function useDocThreads(path: string | null): { threads: CommentThread[]; loaded: boolean } {
	const { data } = useQuery(
		trpc.getDocComments.queryOptions({ path: path ?? "" }, { enabled: path !== null }),
	);
	return useMemo(
		() => ({ threads: data?.threads ?? NO_THREADS, loaded: data !== undefined }),
		[data],
	);
}

function errorText(error: unknown): string {
	return error instanceof Error && error.message ? error.message : "Could not save the comment";
}

export interface CommentActions {
	/** Resolves to the id of the thread it created, or null when the write failed. */
	addThread(anchor: CommentAnchorInput, body: string): Promise<string | null>;
	/** `upgrade`, on each write: the table cell a thread anchored by text was found on. */
	reply(threadId: string, body: string, upgrade?: CellUpgrade): Promise<CommentThread[] | null>;
	edit(
		threadId: string,
		messageId: string,
		body: string,
		upgrade?: CellUpgrade,
	): Promise<CommentThread[] | null>;
	setResolved(
		threadId: string,
		resolved: boolean,
		upgrade?: CellUpgrade,
	): Promise<CommentThread[] | null>;
}

type CommentAnchorInput = {
	heading: string | null;
	block: string;
	quote: string;
	cell?: CellAnchor;
};
type CellUpgrade = { cell: CellAnchor; value: string };

/**
 * Runs one comment mutation. The response carries the full thread list, which
 * replaces the cached one at once. A failure becomes a danger toast with the
 * server's message and resolves to null, so callers keep their draft text.
 */
async function runWrite(
	path: string,
	call: () => Promise<{ threads: CommentThread[] }>,
): Promise<CommentThread[] | null> {
	markSelfWrite(path);
	try {
		const result = await call();
		markSelfWrite(path);
		queryClient.setQueryData(trpc.getDocComments.queryKey({ path }), (cached) => ({
			diagnostics: cached?.diagnostics ?? [],
			threads: result.threads,
		}));
		return result.threads;
	} catch (error) {
		pushToast({ tone: "danger", text: errorText(error), dedupeKey: "comment-error" });
		return null;
	}
}

// Each response is a snapshot of the whole thread list. Two writes in flight
// for one doc could land out of order and roll the cache back, so a doc's
// writes run one after another.
const writeQueue = createWriteQueue();

function write(
	path: string,
	call: () => Promise<{ threads: CommentThread[] }>,
): Promise<CommentThread[] | null> {
	return writeQueue.run(path, () => runWrite(path, call));
}

export function commentActions(path: string): CommentActions {
	return {
		addThread: async (anchor, body) => {
			// The server names the thread it created; the returned list can also hold
			// threads someone else added since this tab last fetched.
			let created: string | null = null;
			const threads = await write(path, async () => {
				const result = await trpcClient.addCommentThread.mutate({ path, anchor, body });
				created = result.threadId;
				return result;
			});
			return threads ? created : null;
		},
		// The web is served by its own server, which stores cell anchors: no version check. An
		// absent `upgrade` is left out of the request's JSON.
		reply: (threadId, body, upgrade) =>
			write(path, () => trpcClient.addCommentReply.mutate({ path, threadId, body, upgrade })),
		edit: (threadId, messageId, body, upgrade) =>
			write(path, () =>
				trpcClient.editComment.mutate({
					path,
					threadId,
					messageId,
					body,
					upgrade,
				}),
			),
		setResolved: (threadId, resolved, upgrade) =>
			write(path, () =>
				trpcClient.setCommentThreadResolved.mutate({
					path,
					threadId,
					resolved,
					upgrade,
				}),
			),
	};
}
