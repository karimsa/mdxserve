import { captureAnchor, type AnchorFields } from "@mdxserve/client/comments/anchor";
import type { TreeBlocks } from "@mdxserve/client/comments/tree-blocks";

/**
 * The anchor of a comment on a whole Markdown table cell: all of the block's text, as the web's
 * `captureSelection` makes it from a selection of the whole `td` (quote and block are the same
 * normalized text). Null when the cell is not one of the document's blocks (padding, a table
 * the tree has no text for) or has no text.
 */
export function wholeCellAnchor(blocks: TreeBlocks, cell: object): AnchorFields | null {
	const position = blocks.positionOf(cell);
	if (position === undefined) return null;
	return captureAnchor(blocks.descriptions, {
		blockIndex: position,
		start: { node: 0, offset: 0 },
		end: null,
	});
}
