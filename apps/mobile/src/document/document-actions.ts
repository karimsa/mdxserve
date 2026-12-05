/** What a document offers beside its text: its comments and its table of contents. */
export interface DocumentActionsProps {
	/** The Comments action: how many threads are open, and what pressing it does. Absent: none. */
	comments?: { open: number; onPress: () => void };
	/** Opens the table of contents. Absent for a document with no headings. */
	onContents?: () => void;
	/** Whether the document is in front: no sheet, menu or other screen over it. */
	inFront: boolean;
}

/** The Comments action's accessibility label, the same in the header and the floating menu. */
export function commentsLabel(open: number): string {
	return `Comments, ${open} open`;
}
