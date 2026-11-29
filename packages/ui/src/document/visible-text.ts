import type { InlineNode, TreeNode } from "@mdxserve/client/document/tree-types";
import { textOf } from "./text-runs";

/**
 * The text the app draws for `nodes` (nodes.tsx through elements.tsx): what a reader sees, so
 * what a table cell's Copy puts on the pasteboard and what VoiceOver reads for it. Text with each
 * run of whitespace as one space (`textOf`, as `MarkedText` draws it), inline code as written, no
 * markup, a link's text, an inline builtin's label (its children, or a string `children` prop),
 * `[n]` for a footnote reference, and a new line for a hard break or `<br>`. Images and a
 * tooltip's bubble draw no text. `footnotes` are the document's footnote numbers by label.
 *
 * A comment's anchor text (`collectTreeBlocks`) is the web's DOM text instead, and differs on
 * purpose: it keeps soft line breaks as written (its matching normalizes whitespace itself), has
 * nothing for a `<br>` and the bare number for a footnote reference, because the web's `<br>`
 * holds no text node and its brackets are CSS.
 *
 * The app's table tests (apps/mobile/tests/table-menu-copy.property.test.tsx) hold this to the
 * rendered text.
 */
export function visibleText(
	nodes: readonly TreeNode[],
	footnotes: ReadonlyMap<string, number> = new Map(),
): string {
	let text = "";
	for (const node of nodes as readonly (TreeNode | InlineNode)[]) {
		switch (node.type) {
			case "text":
				text += textOf(node.value);
				break;
			case "inlineCode":
				text += node.value;
				break;
			case "break":
				text += "\n";
				break;
			case "footnoteReference":
				text += `[${footnotes.get(node.label) ?? "?"}]`;
				break;
			case "element":
				if (node.tag === "br") text += "\n";
				else text += visibleText(node.children, footnotes);
				break;
			case "component":
				// `<Kbd children="Enter" />` draws its string `children` prop.
				if (node.children.length > 0) text += visibleText(node.children, footnotes);
				else if (typeof node.props.children === "string") text += node.props.children;
				break;
			case "emphasis":
			case "strong":
			case "delete":
			case "link":
			case "paragraph":
				text += visibleText(node.children, footnotes);
				break;
			default:
				break;
		}
	}
	return text;
}
