import type { MarkdownRendererHelpers } from "@tiptap/core";
import { renderTableToMarkdown, Table, TableKit } from "@tiptap/extension-table";

/**
 * A bare `|` inside a table row always ends the cell, even inside inline
 * code, so a cell's own pipes have to be written `\|`. Tiptap's table
 * serializer writes them bare: a cell holding `a | b` (parsed from `a \| b`)
 * comes back as two cells, and a code span split that way leaves its
 * `{ … }` outside the backticks, where it is an MDX expression.
 */
function escapeCellPipes(markdown: string): string {
	return markdown.replaceAll("|", "\\|");
}

// renderTableToMarkdown renders each cell through `renderChildren` and
// nothing else, so escaping there touches cell content only, never the
// delimiters it writes around it.
const PipeSafeTable = Table.extend({
	renderMarkdown: (node, helpers) => {
		const cellHelpers: MarkdownRendererHelpers = {
			...helpers,
			renderChildren: (nodes, separator) =>
				escapeCellPipes(helpers.renderChildren(nodes, separator)),
		};
		return renderTableToMarkdown(node, cellHelpers);
	},
});

/** TableKit, with a table whose cells keep their `|` when saved. */
export const EditorTableKit = [TableKit.configure({ table: false }), PipeSafeTable];
