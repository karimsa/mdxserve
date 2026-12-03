import { useEffect } from "react";
import type { CommentsModel } from "./model";

/** How many open documents hold a comment the reader has not sent. */
let holders = 0;

/**
 * Whether the reader is writing a comment: a new thread, a reply or an edit with its text kept
 * in the model. Navigating away from the document would not lose it (the screen stays in its
 * stack), but a document pushed on top is not what the reader was doing, so a request to open
 * another one asks first.
 */
export function hasUnsavedComment(
	model: Pick<CommentsModel, "draft" | "replyDrafts" | "edits">,
): boolean {
	return (
		model.draft !== null ||
		model.edits.size > 0 ||
		Object.values(model.replyDrafts).some((text) => text !== "")
	);
}

/** Whether any open document is holding a comment the reader is writing. */
export function anyUnsavedComment(): boolean {
	return holders > 0;
}

/** Tells `anyUnsavedComment` that this document holds a comment being written, while `unsaved`. */
export function useReportUnsavedComment(unsaved: boolean): void {
	useEffect(() => {
		if (!unsaved) return undefined;
		holders += 1;
		return () => {
			holders -= 1;
		};
	}, [unsaved]);
}
