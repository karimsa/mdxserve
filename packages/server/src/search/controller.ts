import { z } from "zod";
import { procedure } from "../api/trpc.js";

const searchDocsInput = z.object({ query: z.string() });

// Matches src/search/service.ts's SearchResult, plus `score` from the MiniSearch hit
// so the stdio bridge can merge results across servers.
/** @internal Exported for its tests. */
export const searchResultSchema = z.object({
	path: z.string(),
	/** Display label: `"<rootName>/<relative path>"`. */
	label: z.string(),
	title: z.string(),
	excerpt: z.string(),
	/** Query terms MiniSearch matched for this hit, for client-side highlighting. */
	terms: z.array(z.string()),
	score: z.number(),
	/**
	 * The ID (in the `getDocument` tree) of the innermost section or tab that
	 * contains the line the excerpt came from; null when there is no such line,
	 * it is in no section or tab, or the server cannot parse documents.
	 */
	targetId: z.string().nullable(),
});

const searchDocsResultSchema = z.object({ results: z.array(searchResultSchema) });

const searchDocs = procedure(
	"Full-text search across the titles, headings, and bodies of every document, ranked, capped at 30 results. Used by the ⌘K search dialog and `mdxserve search`; an empty query returns documents in listing order.",
)
	.input(searchDocsInput)
	.output(searchDocsResultSchema)
	.query(({ ctx, input }) =>
		ctx.search.search(ctx.rootInfos, input.query, ctx.permissions === "restricted"),
	);

export const searchController = { searchDocs };
