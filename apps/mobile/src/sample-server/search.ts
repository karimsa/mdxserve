import {
	createSearchIndex,
	indexedDoc,
	searchCorpus,
	type SearchResult,
} from "@mdxserve/shared/search";
import type { CorpusEntry } from "./data";

/**
 * The sample's full-text search: the server's own index options, ranking and excerpts
 * (`@mdxserve/shared/search`) over the corpus the generator recorded. The index is built on the
 * first search and kept; a document `isGone` names is left out of the results.
 */
export class SampleSearch {
	private index: ReturnType<typeof createSearchIndex> | undefined;
	private readonly byPath: Map<string, CorpusEntry>;

	constructor(private readonly corpus: readonly CorpusEntry[]) {
		this.byPath = new Map(corpus.map((entry) => [entry.path, entry]));
	}

	search(rawQuery: string, isGone: (path: string) => boolean = () => false): SearchResult[] {
		if (!this.index) {
			const index = createSearchIndex();
			for (const entry of this.corpus)
				index.add(indexedDoc(entry.path, entry.title, entry.label, entry.classified));
			this.index = index;
		}
		const present = (path: string) => (isGone(path) ? undefined : this.byPath.get(path));
		return searchCorpus({
			index: this.index,
			rawQuery,
			order: this.corpus.map((entry) => entry.path).filter((path) => present(path) !== undefined),
			read: present,
			targetFor: (path, bodyIndex) =>
				bodyIndex === null ? null : (this.byPath.get(path)?.targets[bodyIndex] ?? null),
		});
	}
}
