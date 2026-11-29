import MiniSearch, { type Options, type SearchResult as MiniSearchHit } from "minisearch";

/**
 * Full-text search's ranking and excerpts, shared by the server (which indexes the files of
 * its roots, `packages/server/src/search/service.ts`) and the app's sample server (which
 * indexes its bundled documents). Reading files, keeping the index in step with them and
 * finding a hit's section stay with each caller.
 */

export interface SearchResult {
	path: string;
	/** Display label: `"<rootName>/<relative path>"`. */
	label: string;
	title: string;
	excerpt: string;
	/** Query terms MiniSearch matched for this hit, for client-side highlighting. */
	terms: string[];
	/** MiniSearch's relevance score for this hit; 1 for an empty (tree-order) query. */
	score: number;
	/**
	 * The ID, in the `getDocument` tree, of the innermost section or tab that contains the hit
	 * line (the line the excerpt came from); null when there is no hit line, it lies outside
	 * every section and tab, or the caller cannot tell.
	 */
	targetId: string | null;
}

/** A document's lines, split as the index sees them. */
export interface ClassifiedLines {
	headings: string[];
	body: string[];
	/** Index into the body lines of each entry of `headings`. */
	headingIndexes: number[];
	/** Index into the body lines of each entry of `body`. */
	bodyIndexes: number[];
}

/** What the index holds for one document. */
export interface IndexedDoc {
	id: string;
	title: string;
	/** `"<rootName>/<relative path>"`: searchable, and reused as the display label. */
	path: string;
	/** Section headings (h2+) with their `#` markers stripped. */
	headings: string;
	body: string;
}

const MAX_RESULTS = 30;
const EXCERPT_LENGTH = 120;

const INDEX_OPTIONS: Options<IndexedDoc> = {
	fields: ["title", "path", "headings", "body"],
	storeFields: ["title", "path"],
	// Split the path field on separators too, so `nested-page` and
	// `deep` match `docs/nested/deep/05-nested-page.md`.
	tokenize: (text, fieldName) =>
		fieldName === "path"
			? text.split(/[/\-_.\s]+/).filter(Boolean)
			: MiniSearch.getDefault("tokenize")(text),
	searchOptions: {
		boost: { title: 3, path: 2, headings: 2 },
		prefix: true,
		fuzzy: 0.2,
		combineWith: "AND",
	},
};

/** An empty index with the server's fields, boosts, tokenizer, prefix and fuzzy settings. */
export function createSearchIndex<Doc extends IndexedDoc = IndexedDoc>(): MiniSearch<Doc> {
	return new MiniSearch<Doc>(INDEX_OPTIONS as Options<Doc>);
}

function stripMarkdown(text: string): string {
	return text
		.replace(/[`*_~]/g, "")
		.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
		.trim();
}

function truncate(text: string, length: number): string {
	const trimmed = text.trim();
	if (trimmed.length <= length) return trimmed;
	return `${trimmed.slice(0, length).trimEnd()}…`;
}

/**
 * Split a doc into section headings (h2+, `#` markers stripped) and body
 * lines. h1 lines are dropped: the title field already carries that text.
 * Anything inside fenced code is body, so a `# comment` in a shell snippet
 * isn't mistaken for a heading.
 */
export function classifyLines(lines: readonly string[]): ClassifiedLines {
	const headings: string[] = [];
	const body: string[] = [];
	const headingIndexes: number[] = [];
	const bodyIndexes: number[] = [];
	let fence: string | null = null;
	let titleSeen = false;
	for (const [index, line] of lines.entries()) {
		const match = line.match(/^\s{0,3}(`{3,}|~{3,})/);
		if (match) {
			const marker = match[1];
			if (!fence) fence = marker;
			else if (marker[0] === fence[0] && marker.length >= fence.length) fence = null;
			body.push(line);
			bodyIndexes.push(index);
			continue;
		}
		// Drop only the first unindented h1 — the line DocCache.read stores as the
		// title field. Every other h1 stays searchable as a heading.
		if (!fence && !titleSeen && /^#\s+\S/.test(line)) {
			titleSeen = true;
			continue;
		}
		if (!fence && /^\s{0,3}#{1,6}\s/.test(line)) {
			headings.push(line.replace(/^\s*#+\s*/, ""));
			headingIndexes.push(index);
		} else {
			body.push(line);
			bodyIndexes.push(index);
		}
	}
	return { headings, body, headingIndexes, bodyIndexes };
}

/** The index entry for a document. */
export function indexedDoc(
	id: string,
	title: string,
	label: string,
	classified: ClassifiedLines,
): IndexedDoc {
	return {
		id,
		title,
		path: label,
		headings: classified.headings.join("\n"),
		body: classified.body.join("\n"),
	};
}

function firstExcerpt(body: readonly string[]): string {
	const line = body.find((candidate) => candidate.trim() !== "");
	return line ? truncate(stripMarkdown(line), EXCERPT_LENGTH) : "";
}

/**
 * Excerpt for a hit: the first section heading, else the first body line,
 * containing any of the terms MiniSearch matched — so the preview shows why
 * the result appeared. Falls back to the doc's first body line. `bodyIndex`
 * is where the matching line sits among the doc's body lines, or null when
 * the excerpt is the fallback.
 */
function matchExcerpt(
	classified: ClassifiedLines,
	terms: readonly string[],
): { excerpt: string; bodyIndex: number | null } {
	const { headings, body, headingIndexes, bodyIndexes } = classified;
	const lowered = terms.map((term) => term.toLowerCase());
	const hit = (line: string) => {
		const lc = line.toLowerCase();
		return lowered.some((term) => lc.includes(term));
	};
	const headingAt = headings.findIndex(hit);
	if (headingAt !== -1) {
		return {
			excerpt: truncate(stripMarkdown(headings[headingAt]), EXCERPT_LENGTH),
			bodyIndex: headingIndexes[headingAt],
		};
	}
	const bodyAt = body.findIndex(hit);
	if (bodyAt !== -1) {
		return {
			excerpt: truncate(stripMarkdown(body[bodyAt]), EXCERPT_LENGTH),
			bodyIndex: bodyIndexes[bodyAt],
		};
	}
	return { excerpt: firstExcerpt(body), bodyIndex: null };
}

/** A searchable document as a caller reads it. */
export interface CorpusDoc {
	label: string;
	title: string;
	classified: ClassifiedLines;
}

/**
 * The results for `rawQuery` over an index that is up to date: at most 30, best first. An
 * empty query lists the first 30 documents of `order` instead. A hit or a document `read`
 * does not know (it is gone) is left out. `targetFor` names the section or tab that holds a
 * hit's body line.
 */
export function searchCorpus<Doc extends IndexedDoc>(options: {
	index: MiniSearch<Doc>;
	rawQuery: string;
	/** Every searchable document id, in tree order. */
	order: readonly string[];
	read: (id: string) => CorpusDoc | undefined;
	targetFor: (id: string, bodyIndex: number | null) => string | null;
}): SearchResult[] {
	const query = options.rawQuery.trim();
	if (query === "") {
		return options.order.slice(0, MAX_RESULTS).flatMap((id) => {
			const doc = options.read(id);
			if (!doc) return [];
			return [
				{
					path: id,
					label: doc.label,
					title: doc.title,
					excerpt: firstExcerpt(doc.classified.body),
					terms: [],
					score: 1,
					targetId: null,
				},
			];
		});
	}
	const hits: MiniSearchHit[] = options.index.search(query).slice(0, MAX_RESULTS);
	return hits.flatMap((hit) => {
		const id = hit.id as string;
		const doc = options.read(id);
		if (!doc) return [];
		const terms = hit.terms.length > 0 ? hit.terms : [query];
		const { excerpt, bodyIndex } = matchExcerpt(doc.classified, terms);
		return [
			{
				path: id,
				label: (hit.path as string | undefined) ?? doc.label,
				title: (hit.title as string | undefined) ?? doc.title,
				excerpt,
				terms,
				score: hit.score,
				targetId: options.targetFor(id, bodyIndex),
			},
		];
	});
}
