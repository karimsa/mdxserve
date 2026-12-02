import type { DocCache } from "../docs/doc-cache.js";
import { resolveDirPath } from "../roots/paths.js";
import { rootInfoFor, type RootInfo } from "../roots/root-info.js";
import { readListing, type FolderListing } from "./folder.js";
import { readNestedListing, type ListingNode } from "./nested-listing.js";

export type FolderListingResult =
	{ kind: "ok"; listing: FolderListing } | { kind: "not-found"; message: string };

interface ListingRoot {
	name: string;
	dir: string;
	nodes: ListingNode[];
}

export type NestedListingResult =
	{ kind: "ok"; roots: ListingRoot[]; dirAbs?: string } | { kind: "not-found"; message: string };

/**
 * Resolves and reads folder listings and nested listings for the mounted roots.
 */
export class ListingService {
	constructor(
		private readonly rootInfos: RootInfo[],
		private readonly docCache: DocCache,
		private readonly restrictedPaths = false,
	) {}

	/**
	 * Reads the folder listing for the absolute directory `inputPath`.
	 *
	 * Resolution goes through `resolveDirPath` — per-segment servability plus a
	 * realpath containment check — so every caller gets the same answer to "is
	 * this directory servable?". The site's directory route used to do its own
	 * weaker `resolveRoot` + `stat` check, which meant a symlinked directory
	 * pointing out of a root was refused by the API and served by a browser
	 * navigation; both now come through here.
	 */
	async folderListing(inputPath: string): Promise<FolderListingResult> {
		const resolved = await resolveDirPath(
			this.rootInfos.map((rootInfo) => rootInfo.dir),
			inputPath,
			this.restrictedPaths,
		);
		if (!resolved.ok) return { kind: "not-found", message: "Not found" };

		return {
			kind: "ok",
			listing: readListing(
				resolved.abs,
				rootInfoFor(this.rootInfos, resolved.root),
				this.docCache,
				this.restrictedPaths,
			),
		};
	}

	/**
	 * Returns the listing of every mounted root when `input.path` is
	 * undefined, or — when given — of the single root that owns that
	 * directory, with `dirAbs` set to the resolved directory.
	 */
	async nestedListing(input: { path?: string; maxDepth: number }): Promise<NestedListingResult> {
		if (input.path === undefined) {
			return {
				kind: "ok",
				roots: this.rootInfos.map((rootInfo) => ({
					name: rootInfo.name,
					dir: rootInfo.dir,
					nodes: readNestedListing(
						rootInfo.dir,
						input.maxDepth,
						this.restrictedPaths ? rootInfo.dir : undefined,
					),
				})),
			};
		}

		const resolved = await resolveDirPath(
			this.rootInfos.map((rootInfo) => rootInfo.dir),
			input.path,
			this.restrictedPaths,
		);
		if (!resolved.ok) {
			return { kind: "not-found", message: resolved.error };
		}

		const rootInfo = rootInfoFor(this.rootInfos, resolved.root);
		return {
			kind: "ok",
			dirAbs: resolved.abs,
			roots: [
				{
					name: rootInfo.name,
					dir: rootInfo.dir,
					nodes: readNestedListing(
						resolved.abs,
						input.maxDepth,
						this.restrictedPaths ? resolved.root : undefined,
					),
				},
			],
		};
	}
}
