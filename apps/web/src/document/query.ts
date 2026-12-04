import { queryClient, trpc } from "../api";

/**
 * The query for one document's tree. Structural sharing stays on (TanStack
 * Query's default): after a refetch every subtree that is deep-equal to the
 * previous one keeps its object, so the memoized node renderers skip it.
 */
export function documentQueryOptions(path: string) {
	return trpc.getDocument.queryOptions({ path }, { staleTime: Infinity });
}

/**
 * Refetch a document that changed on disk, if this tab has it, and its API explorers: the
 * server signals a document when a spec it names changes too.
 */
export async function invalidateDocument(path: string): Promise<void> {
	await Promise.all([
		queryClient.invalidateQueries({ ...trpc.getDocument.queryFilter({ path }) }),
		queryClient.invalidateQueries({
			...trpc.getApiExplorer.queryFilter(),
			predicate: (query) =>
				(query.queryKey[1] as { input?: { path?: string } } | undefined)?.input?.path === path,
		}),
	]);
}

/** True when this tab has fetched (or is fetching) the document at `path`. */
export function hasDocument(path: string): boolean {
	return queryClient.getQueryState(trpc.getDocument.queryKey({ path })) !== undefined;
}
