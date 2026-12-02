import fs from "node:fs";
import path from "node:path";
import { isServableWithin, isServable } from "../roots/servable.js";

// The file watcher skips the same directories (src/http/watch-signals.ts), so
// the listing never surfaces directories we don't watch for changes.
const LISTING_IGNORED_DIRS = new Set([
	".git",
	"node_modules",
	".mdxserve",
	".venv",
	"venv",
	".cache",
	"dist",
	"build",
	"target",
	"__pycache__",
]);

/** Whether a directory with this name is left out of the listing and of the file watcher. */
export function isIgnoredDir(name: string): boolean {
	return LISTING_IGNORED_DIRS.has(name);
}

export interface ListingNode {
	name: string;
	/** Absolute filesystem path; directories end in "/". */
	path: string;
	isDir: boolean;
	isDoc: boolean;
	/** Last modified time, epoch milliseconds. */
	mtime?: number;
	children?: ListingNode[];
}

/**
 * Recursively read the listing rooted at the absolute directory `dirAbs`.
 * Only .md/.mdx files and directories that (transitively) contain at least
 * one doc are included. Purely data — no HTML.
 */
export function readNestedListing(
	dirAbs: string,
	maxDepth = 8,
	containingRoot?: string,
): ListingNode[] {
	function walk(dir: string, depth: number): ListingNode[] {
		let dirents: fs.Dirent[];
		try {
			dirents = fs.readdirSync(dir, { withFileTypes: true });
		} catch {
			return [];
		}

		const nodes: ListingNode[] = [];
		for (const dirent of dirents) {
			if (!isServable(dirent.name)) continue;
			const abs = path.join(dir, dirent.name);
			if (containingRoot && !isServableWithin(containingRoot, abs)) continue;

			if (dirent.isDirectory()) {
				if (LISTING_IGNORED_DIRS.has(dirent.name)) continue;
				if (depth >= maxDepth) continue;
				const children = walk(abs, depth + 1);
				if (children.length === 0) continue;
				let mtime: number | undefined;
				try {
					mtime = fs.statSync(abs).mtimeMs;
				} catch {
					mtime = undefined;
				}
				nodes.push({
					name: dirent.name,
					path: `${abs}/`,
					isDir: true,
					isDoc: false,
					mtime,
					children,
				});
				continue;
			}

			const ext = path.extname(dirent.name).toLowerCase();
			if (ext !== ".md" && ext !== ".mdx") continue;

			let mtime: number | undefined;
			try {
				mtime = fs.statSync(abs).mtimeMs;
			} catch {
				mtime = undefined;
			}
			nodes.push({
				name: dirent.name,
				path: abs,
				isDir: false,
				isDoc: true,
				mtime,
			});
		}

		nodes.sort((first, second) => {
			if (first.isDir !== second.isDir) return first.isDir ? -1 : 1;
			return first.name.localeCompare(second.name, undefined, { sensitivity: "base" });
		});

		return nodes;
	}

	return walk(dirAbs, 0);
}
