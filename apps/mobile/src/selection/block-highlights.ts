import { useRef, useSyncExternalStore } from "react";
import type { Highlight } from "@mdxserve/client/comments/highlights";
import type { CommentHighlights } from "@mdxserve/ui/document/comment-highlights";

const NO_SUBSCRIBE: CommentHighlights["subscribe"] = () => () => {};

/** The highlights on a block's text nodes and the active thread, as `blockRuns` reads them. */
interface BlockHighlights {
	highlights: ReadonlyMap<object, readonly Highlight[] | undefined>;
	active: string | null;
}

const NO_HIGHLIGHTS: BlockHighlights = { highlights: new Map(), active: null };

/**
 * The highlights on a block's text nodes and the active thread, as one value that changes only when
 * one of them does, so the block redraws only then.
 */
export function useBlockHighlights(
	context: CommentHighlights | null,
	sources: readonly (object | null)[] | undefined,
): BlockHighlights {
	const last = useRef<BlockHighlights>(NO_HIGHLIGHTS);
	return useSyncExternalStore(context?.subscribe ?? NO_SUBSCRIBE, () => {
		if (!context || !sources) return NO_HIGHLIGHTS;
		const previous = last.current;
		const highlights = new Map<object, readonly Highlight[] | undefined>();
		let same = previous.active === context.activeThread();
		for (const source of sources) {
			if (!source) continue;
			const list = context.highlightsOf(source);
			highlights.set(source, list);
			if (previous.highlights.get(source) !== list || !previous.highlights.has(source))
				same = false;
		}
		if (same && previous.highlights.size === highlights.size) return previous;
		last.current = { highlights, active: context.activeThread() };
		return last.current;
	});
}
