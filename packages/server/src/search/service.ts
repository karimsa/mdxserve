import fs from "node:fs";
import path from "node:path";
import {
	classifyLines,
	createSearchIndex,
	indexedDoc,
	searchCorpus,
	type ClassifiedLines,
	type IndexedDoc,
	type SearchResult,
} from "@mdxserve/shared/search";
import { readNestedListing, type ListingNode } from "../listing/nested-listing.js";
import type { DocCache } from "../docs/doc-cache.js";
import type { RootInfo } from "../roots/root-info.js";
import type { DocumentService } from "../document/service.js";
import { leadingFrontmatter } from "../docs/frontmatter.js";

export type { SearchResult } from "@mdxserve/shared/search";

/** One document as the index reads it, with the section or tab of each of its body lines. */
export interface CorpusEntry {
	path: string;
	label: string;
	title: string;
	classified: ClassifiedLines;
	/** By body line (`classified`'s indexes): the target a hit on that line gets. */
	targets: (string | null)[];
}

/** The lines of a section or tab, by its ID in the document tree. */
interface TargetRange {
	id: string;
	startLine: number;
	endLine: number;
}

interface TargetRanges {
	mtime: number;
	ranges: TargetRange[];
	/** How many file lines come before the first body line (the frontmatter's). */
	offset: number;
}

// Larger docs are searchable but get no target: parsing one per hit is not worth it.
const MAX_TARGET_BYTES = 2 * 1024 * 1024;

/** Every section ID and tab ID in a document tree, however deeply it is nested. */
function collectTargetIds(node: unknown, out: Set<string>): void {
	if (Array.isArray(node)) {
		for (const child of node) collectTargetIds(child, out);
		return;
	}
	if (typeof node !== "object" || node === null) return;
	const record = node as Record<string, unknown>;
	if (record.type === "section" && typeof record.id === "string") out.add(record.id);
	if (record.type === "tabs" && Array.isArray(record.tabs)) {
		for (const tab of record.tabs as { id?: unknown }[]) {
			if (typeof tab?.id === "string") out.add(tab.id);
		}
	}
	for (const value of Object.values(record)) collectTargetIds(value, out);
}

/** An index entry, with the mtime it was read at. */
type TimedDoc = IndexedDoc & { mtime: number };

function flatten(nodes: ListingNode[], out: ListingNode[] = []): ListingNode[] {
	for (const node of nodes) {
		if (node.isDoc) out.push(node);
		if (node.children) flatten(node.children, out);
	}
	return out;
}

/**
 * One MiniSearch index for the whole server, spanning every mounted root,
 * kept in sync incrementally: every search diffs the current trees (path +
 * mtime) against what's indexed and only re-reads docs that were added,
 * changed, or removed. Doc ids are absolute paths, so they never collide
 * across roots and scores are directly comparable.
 */
export class SearchService {
	constructor(
		private readonly docCache: DocCache,
		private readonly document?: DocumentService,
	) {}

	/** The section and tab ranges of each parsed doc, valid for the mtime they were computed at. */
	private readonly targetRanges = new Map<string, TargetRanges>();

	/** The ranges of every section and tab in a doc; empty when it cannot be read or parsed. */
	private rangesOf(absPath: string, mtime: number): TargetRanges {
		const empty = { mtime, ranges: [], offset: 0 };
		const document = this.document;
		if (!document) return empty;
		const cached = this.targetRanges.get(absPath);
		if (cached && cached.mtime === mtime) return cached;

		let ranges: TargetRange[] = [];
		let offset = 0;
		try {
			if (fs.statSync(absPath).size <= MAX_TARGET_BYTES) {
				const source = fs.readFileSync(absPath, "utf8");
				// bodyLines starts after the frontmatter, so a body index is a file
				// line only once the frontmatter's own lines are added back.
				offset = leadingFrontmatter(source)?.endLine ?? 0;
				const parsed = document.parse(source, absPath);
				const ids = new Set<string>();
				collectTargetIds(parsed.tree.children, ids);
				ranges = [...ids].flatMap((id) => {
					const range = parsed.ranges.get(id);
					return range ? [{ id, ...range }] : [];
				});
			}
		} catch {
			ranges = [];
		}
		const entry = { mtime, ranges, offset };
		this.targetRanges.set(absPath, entry);
		return entry;
	}

	/**
	 * The innermost section or tab containing body line `bodyIndex` (0-based,
	 * counted after the frontmatter), or null.
	 */
	private targetIdFor(absPath: string, mtime: number, bodyIndex: number | null): string | null {
		if (bodyIndex === null || !this.document) return null;
		const { ranges, offset } = this.rangesOf(absPath, mtime);
		const line = offset + bodyIndex + 1;
		let best: TargetRange | null = null;
		for (const range of ranges) {
			if (line < range.startLine || line > range.endLine) continue;
			if (!best || range.endLine - range.startLine <= best.endLine - best.startLine) best = range;
		}
		return best?.id ?? null;
	}

	private readonly mini = createSearchIndex<TimedDoc>();
	private readonly indexed = new Map<string, TimedDoc>();

	/** Bring the index up to date and return the docs in tree order. */
	sync(roots: RootInfo[], restrictedPaths = false): ListingNode[] {
		const allNodes: ListingNode[] = [];
		const seen = new Set<string>();

		for (const root of roots) {
			const nodes = flatten(readNestedListing(root.dir, 8, restrictedPaths ? root.dir : undefined));
			for (const node of nodes) {
				allNodes.push(node);
				seen.add(node.path);
				const mtime = node.mtime ?? 0;
				// The label carries the root's display name, which can change
				// between calls when roots with colliding basenames come and go
				// (the stdio bridge unions roots from independent servers), so a
				// label change must re-index just like an edit does.
				const label = `${root.name}/${path.relative(root.dir, node.path)}`;
				const existing = this.indexed.get(node.path);
				if (existing && existing.mtime === mtime && existing.path === label) continue;

				const doc = this.docCache.read(node.path, mtime);
				const entry: TimedDoc = {
					...indexedDoc(node.path, doc.h1 ?? node.name, label, classifyLines(doc.bodyLines)),
					mtime,
				};
				// `remove` (not `replace`/`discard`): MiniSearch only marks a discarded
				// doc and keeps counting it toward document count and term frequencies
				// until an async vacuum, which skews BM25 so an edited doc outranks an
				// identical unedited one. `remove` needs the exact indexed fields,
				// which is why the previous entry is kept in `indexed`.
				if (existing) this.mini.remove(existing);
				this.mini.add(entry);
				this.indexed.set(node.path, entry);
			}
		}

		for (const [id, entry] of this.indexed) {
			if (seen.has(id)) continue;
			this.mini.remove(entry);
			this.indexed.delete(id);
		}

		return allNodes;
	}

	/**
	 * Full-text search of doc titles and bodies across every mounted root for
	 * `rawQuery`, powered by MiniSearch (prefix + light fuzzy matching, titles boosted).
	 * Purely data — no HTML.
	 */
	search(
		roots: RootInfo[],
		rawQuery: string,
		restrictedPaths = false,
	): { results: SearchResult[] } {
		const nodes = this.sync(roots, restrictedPaths);
		const byPath = new Map(nodes.map((node) => [node.path, node]));
		return {
			results: searchCorpus({
				index: this.mini,
				rawQuery,
				order: nodes.map((node) => node.path),
				read: (id) => {
					const node = byPath.get(id);
					if (!node) return undefined;
					const doc = this.docCache.read(node.path, node.mtime ?? 0);
					return {
						label: this.indexed.get(node.path)?.path ?? node.name,
						title: doc.h1 ?? node.name,
						classified: classifyLines(doc.bodyLines),
					};
				},
				targetFor: (id, bodyIndex) => this.targetIdFor(id, byPath.get(id)?.mtime ?? 0, bodyIndex),
			}),
		};
	}

	/**
	 * Every document of `roots` in tree order, as `search` reads it. The app's sample server
	 * generator records it, so the phone ranks, excerpts and targets hits as this service does.
	 */
	corpus(roots: RootInfo[]): CorpusEntry[] {
		return this.sync(roots).map((node) => {
			const mtime = node.mtime ?? 0;
			const doc = this.docCache.read(node.path, mtime);
			return {
				path: node.path,
				label: this.indexed.get(node.path)?.path ?? node.name,
				title: doc.h1 ?? node.name,
				classified: classifyLines(doc.bodyLines),
				targets: doc.bodyLines.map((_, index) => this.targetIdFor(node.path, mtime, index)),
			};
		});
	}
}
