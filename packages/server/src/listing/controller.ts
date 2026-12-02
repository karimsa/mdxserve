import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { procedure } from "../api/trpc.js";
import type { ListingNode } from "./nested-listing.js";
import { ListingService } from "./service.js";

const listingEntrySchema = z.object({
	name: z.string(),
	isDir: z.boolean(),
	isDoc: z.boolean(),
	/** Plain-text first h1 of the doc, when it has one. */
	title: z.string().optional(),
	/** The same h1 as inline HTML, for display. */
	titleHtml: z.string().optional(),
	size: z.number().optional(),
	/** Last modified time, epoch milliseconds. */
	mtime: z.number().optional(),
});

const getFolderListingInput = z.object({ path: z.string() });

// Matches src/listing/folder.ts's FolderListing; the "listing" kind on the
// client-side Route is added separately. The app's sample server generator checks its
// recorded listings with it.
export const folderListingSchema = z.object({
	path: z.string(),
	rootName: z.string(),
	rootDir: z.string(),
	entries: z.array(listingEntrySchema),
});

const getDocTreeInput = z.object({
	path: z.string().optional(),
	maxDepth: z.number().int().min(1).max(8).default(8),
});

// Recursive schema via zod 4 getter syntax: `children` refers back to
// `listingNodeSchema` itself, so the reference must be lazy.
/** @internal Exported for its tests. */
export const listingNodeSchema: z.ZodType<ListingNode> = z.object({
	name: z.string(),
	/** Absolute filesystem path; directories end in "/". */
	path: z.string(),
	isDir: z.boolean(),
	isDoc: z.boolean(),
	/** Last modified time, epoch milliseconds. */
	mtime: z.number().optional(),
	get children() {
		return z.array(listingNodeSchema).optional();
	},
});

const listingRootSchema = z.object({
	name: z.string(),
	dir: z.string(),
	nodes: z.array(listingNodeSchema),
});

const nestedListingSchema = z.object({
	roots: z.array(listingRootSchema),
});

const getFolderListing = procedure(
	"Lists the entries (subfolders and .md/.mdx docs, with titles, sizes, and mtimes) of one folder under a served root. Used by the folder view and the sidebar when a folder is opened or changes on disk.",
)
	.input(getFolderListingInput)
	.output(folderListingSchema)
	.query(async ({ ctx, input }) => {
		const listingService = new ListingService(
			ctx.rootInfos,
			ctx.docCache,
			ctx.permissions === "restricted",
		);
		const result = await listingService.folderListing(input.path);
		if (result.kind === "not-found") {
			throw new TRPCError({ code: "NOT_FOUND", message: "Not found" });
		}
		return result.listing;
	});

const getDocTree = procedure(
	"Returns the full listing of every served root, or of one directory, up to maxDepth levels. Used by the sidebar, ⌘K search, prev/next navigation, and `mdxserve docs`.",
)
	.input(getDocTreeInput)
	.output(nestedListingSchema)
	.query(async ({ ctx, input }) => {
		const listingService = new ListingService(
			ctx.rootInfos,
			ctx.docCache,
			ctx.permissions === "restricted",
		);
		const result = await listingService.nestedListing({
			path: input.path,
			maxDepth: input.maxDepth,
		});
		if (result.kind === "not-found") {
			throw new TRPCError({ code: "NOT_FOUND", message: result.message });
		}
		return { roots: result.roots };
	});

export const listingController = { getFolderListing, getDocTree };

export type ListingRoot = z.infer<typeof listingRootSchema>;
