import { useRef, useSyncExternalStore } from "react";
import type { TextMark } from "@mdxserve/client/comments/marks";
import type { CommentMarks } from "@mdxserve/ui/document/comment-marks";

const NO_SUBSCRIBE: CommentMarks["subscribe"] = () => () => {};

/** The marks on a block's text nodes and the active thread, as `blockRuns` reads them. */
interface BlockMarks {
	marks: ReadonlyMap<object, readonly TextMark[] | undefined>;
	active: string | null;
}

const NO_MARKS: BlockMarks = { marks: new Map(), active: null };

/**
 * The marks on a block's text nodes and the active thread, as one value that changes only when
 * one of them does, so the block redraws only then.
 */
export function useBlockMarks(
	context: CommentMarks | null,
	sources: readonly (object | null)[] | undefined,
): BlockMarks {
	const last = useRef<BlockMarks>(NO_MARKS);
	return useSyncExternalStore(context?.subscribe ?? NO_SUBSCRIBE, () => {
		if (!context || !sources) return NO_MARKS;
		const previous = last.current;
		const marks = new Map<object, readonly TextMark[] | undefined>();
		let same = previous.active === context.activeThread();
		for (const source of sources) {
			if (!source) continue;
			const list = context.marksOf(source);
			marks.set(source, list);
			if (previous.marks.get(source) !== list || !previous.marks.has(source)) same = false;
		}
		if (same && previous.marks.size === marks.size) return previous;
		last.current = { marks, active: context.activeThread() };
		return last.current;
	});
}
