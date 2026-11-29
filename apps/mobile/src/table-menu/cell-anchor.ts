import { captureAnchor, type AnchorFields } from "@mdxserve/client/comments/anchor";
import { cellAnchorFields } from "@mdxserve/client/comments/cells";
import type { TreeBlocks } from "@mdxserve/client/comments/tree-blocks";
import type { CellPlace } from "@mdxserve/ui/data-table/cell-menu";

/**
 * The anchor of a comment on a whole table cell or column header. On a server that stores cell
 * anchors (`cellAnchors`), the cell's row and column (`cellAnchorFields`), so any cell with a
 * value takes one, whatever it shows. On an older server, which would drop the cell anchor, the
 * rule before them: only a Markdown cell drawn as written, anchored on all of its block's text as
 * the web's `captureSelection` makes it from a selection of the whole `td`. Null where the cell
 * takes no comment (empty, not one of the document's tables).
 */
export function cellCommentAnchor(
	blocks: TreeBlocks,
	cell: CellPlace,
	cellAnchors: boolean,
): AnchorFields | null {
	const table = blocks.tables.find((candidate) => candidate.model.id === cell.table);
	if (!table) return null;
	if (cellAnchors) return cellAnchorFields(table, cell.row, cell.column);
	if (!cell.written) return null;
	const position = table.cells.get(`${cell.row ?? -1}:${cell.column}`);
	if (position === undefined) return null;
	return captureAnchor(blocks.descriptions, {
		blockIndex: position,
		start: { node: 0, offset: 0 },
		end: null,
	});
}
