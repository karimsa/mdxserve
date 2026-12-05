import type { DocumentActionsProps } from "./document-actions";

/** iOS shows a document's Comments and Contents as buttons in its header. */
export const ACTIONS_IN_HEADER = true;

/** Room below the document's last line for a floating button over it: none here. */
export const ACTIONS_CLEARANCE = 0;

/** The floating menu of a document's actions, which only Android draws (DocumentActions.android.tsx). */
export function DocumentActions(_: DocumentActionsProps) {
	return null;
}
