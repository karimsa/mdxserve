import { tableModelsOf } from "@mdxserve/shared/cell-anchor";
import { indexDocument, type TabStep } from "../document/document-index";
import type { BlockNode, DocumentTree, InlineNode } from "../document/tree-types";
import {
	headingKey,
	normalizeText,
	type BlockDescription,
	type ResolveIndex,
	type ResolveTable,
} from "./anchor";

/*
 * The web client finds a comment's text by reading the DOM (apps/web/src/comments/dom.ts): a
 * block is the innermost `p, li, td, th, h1…h6, pre, summary` (and a few more), and its text is
 * its text nodes joined. The app has no DOM, so this walks the document tree and yields the same
 * blocks, in the same order, with the same text nodes, from what the shared renderers would draw.
 * apps/web/tests/comments-tree-parity.test.tsx holds the two to each other.
 */

interface TreeBlock {
	/** What the renderer passes as `block`: the inline array the text is drawn from, or the code node. */
	key: object;
	kind: "heading" | "paragraph" | "item" | "cell" | "code";
	/** One string per DOM text node the web would have, in order. */
	nodes: readonly string[];
	/** For each string, the tree node whose `value` it is; null for text the tree has no node for. */
	sources: readonly (object | null)[];
	/** `normalizeText(nodes.join(""))`. */
	text: string;
	/** Index into `headings`, or -1 before the first heading. */
	section: number;
	/** The node whose list row draws this block: a top-level section for its heading, else the top-level block that holds it. */
	container: object;
	/** The tabs to select, outermost first, for the block to be visible. */
	tabSteps: readonly TabStep[];
}

/** A table of the document: what cell anchors are found in, and where its list row is. */
interface TreeTable extends ResolveTable {
	/** The node whose list row draws the table, as `TreeBlock.container`. */
	container: object;
	/** The tabs to select, outermost first, for the table to be visible. */
	tabSteps: readonly TabStep[];
}

export interface TreeBlocks {
	blocks: readonly TreeBlock[];
	/** Every Markdown table and `DataTable` the walk reached, in document order. */
	tables: readonly TreeTable[];
	/** The shape `resolveAnchor` takes. */
	index: ResolveIndex;
	/** The shape `captureAnchor` takes. */
	descriptions: readonly BlockDescription[];
	/** A block's position by its `key`. */
	positionOf(key: object): number | undefined;
}

/** Builtins that draw their children (or a string `children` prop) inside their own line of text. */
const PHRASING_BUILTINS = new Set(["Badge", "Kbd", "Tooltip"]);
/** Elements the web's block selector matches. */
const BLOCK_TAGS = new Set(["summary", "td", "th"]);
/** Elements whose children are blocks, a bare run of text among them in no block. */
const CONTAINER_TAGS = new Set(["details", "table", "thead", "tbody", "tr"]);

interface Walk {
	section: number;
	/** The top-level block being walked, or null while still on the chain of sections and preambles from the root. */
	container: object | null;
	tabSteps: readonly TabStep[];
}

type AnyNode = BlockNode | InlineNode;

function isParagraph(node: AnyNode): node is Extract<BlockNode, { type: "paragraph" }> {
	return node.type === "paragraph";
}

export function collectTreeBlocks(tree: DocumentTree): TreeBlocks {
	const footnoteNumbers = indexDocument(tree).footnoteNumbers;
	const blocks: TreeBlock[] = [];
	const tables: TreeTable[] = [];
	const headings: Array<{ key: string; block: number }> = [];
	const positions = new Map<object, number>();

	function inline(nodes: readonly AnyNode[], strings: string[], sources: (object | null)[]): void {
		for (const node of nodes) {
			switch (node.type) {
				case "text":
				case "inlineCode":
					strings.push(node.value);
					sources.push(node);
					break;
				case "emphasis":
				case "strong":
				case "delete":
				case "link":
				case "paragraph":
					inline(node.children, strings, sources);
					break;
				case "element":
					if (node.tag !== "br" && node.tag !== "img") inline(node.children, strings, sources);
					break;
				case "footnoteReference": {
					strings.push(String(footnoteNumbers.get(node.label) ?? "?"));
					sources.push(null);
					break;
				}
				case "component":
					if (!PHRASING_BUILTINS.has(node.name)) break;
					if (node.children.length > 0) inline(node.children, strings, sources);
					else if (typeof node.props.children === "string") {
						strings.push(node.props.children);
						sources.push(null);
					}
					break;
				default:
					break;
			}
		}
	}

	function emit(
		kind: TreeBlock["kind"],
		key: object,
		content: readonly AnyNode[],
		container: object,
		walk: Walk,
	): void {
		const nodes: string[] = [];
		const sources: (object | null)[] = [];
		inline(content, nodes, sources);
		push({ kind, key, nodes, sources, container, walk });
	}

	function push({
		kind,
		key,
		nodes,
		sources,
		container,
		walk,
	}: {
		kind: TreeBlock["kind"];
		key: object;
		nodes: string[];
		sources: (object | null)[];
		container: object;
		walk: Walk;
	}): void {
		positions.set(key, blocks.length);
		blocks.push({
			key,
			kind,
			nodes,
			sources,
			text: normalizeText(nodes.join("")),
			section: walk.section,
			container,
			tabSteps: walk.tabSteps,
		});
	}

	/** The table's model, when it has one (a DataTable with props it cannot read has none). */
	function addTable(
		node: AnyNode,
		cells: ReadonlyMap<string, number>,
		container: object,
		walk: Walk,
	): void {
		const [model] = tableModelsOf({ children: [node] });
		if (!model) return;
		tables.push({
			model,
			block: blocks.length,
			cells,
			heading: walk.section === -1 ? null : headings[walk.section].key,
			container,
			tabSteps: walk.tabSteps,
		});
	}

	function visitAll(nodes: readonly AnyNode[], walk: Walk): Walk {
		let current = walk;
		for (const node of nodes) current = visit(node, current);
		return current;
	}

	/** Visits one node in block position and returns the walk after it (a heading moves the section on). */
	function visit(node: AnyNode, walk: Walk): Walk {
		const container = walk.container ?? node;
		const inside: Walk = { ...walk, container };
		const carry = (after: Walk): Walk => ({ ...walk, section: after.section });
		switch (node.type) {
			case "section": {
				const section = headings.length;
				const headingBlock = blocks.length;
				emit("heading", node.heading, node.heading, container, { ...walk, section });
				headings.push({ key: headingKey(blocks[headingBlock].text), block: headingBlock });
				// A top-level section is a row of its own; its children are rows of theirs.
				return carry(visitAll(node.children, { ...walk, section }));
			}
			case "preamble":
				return carry(visitAll(node.children, walk));
			case "paragraph":
				emit("paragraph", node.children, node.children, container, walk);
				return walk;
			case "blockquote":
				return carry(visitAll(node.children, inside));
			case "list": {
				let current = inside;
				for (const item of node.items) {
					const paragraphs = item.children.filter(isParagraph);
					const [only] = item.children;
					if (item.children.length === 1 && only && isParagraph(only)) {
						// A tight item's text is bare in its `li`, which is the block.
						emit("item", only.children, only.children, container, current);
						continue;
					}
					// One paragraph beside other blocks is bare in an `li` that holds a block, so the
					// web takes its text into no block; two or more each get a `p`.
					const shown =
						paragraphs.length === 1
							? item.children.filter((child) => !isParagraph(child))
							: item.children;
					current = visitAll(shown, current);
				}
				return carry(current);
			}
			case "code":
				// The web draws a Mermaid block as its diagram, its source hidden.
				if (node.lang === "mermaid") return walk;
				push({
					kind: "code",
					key: node,
					nodes: [node.value],
					sources: [node],
					container,
					walk,
				});
				return walk;
			case "table": {
				const cells = new Map<string, number>();
				addTable(node, cells, container, walk);
				node.head.forEach((cell, column) => {
					cells.set(`-1:${column}`, blocks.length);
					emit("cell", cell, cell, container, inside);
				});
				node.rows.forEach((row, index) =>
					row.forEach((cell, column) => {
						if (column < node.head.length) cells.set(`${index}:${column}`, blocks.length);
						emit("cell", cell, cell, container, inside);
					}),
				);
				return walk;
			}
			case "tabs": {
				let current = inside;
				for (const tab of node.tabs)
					current = visitAll(tab.children, {
						...current,
						tabSteps: [...walk.tabSteps, { tabsId: node.id, value: tab.value }],
					});
				return carry(current);
			}
			case "component":
				// A DataTable's cells are props: no block, so no text anchor, is ever in one.
				if (node.name === "DataTable") addTable(node, new Map(), container, walk);
				return carry(visitAll(node.children, inside));
			case "element": {
				const [only] = node.children;
				const single = node.children.length === 1 && only !== undefined && isParagraph(only);
				if (BLOCK_TAGS.has(node.tag)) {
					const holdsBlocks = !single && node.children.some((child) => !isInline(child));
					if (!holdsBlocks) {
						emit(
							node.tag === "summary" ? "paragraph" : "cell",
							node,
							node.children,
							container,
							walk,
						);
						return walk;
					}
				} else if (!CONTAINER_TAGS.has(node.tag) && single) {
					// A phrasing element on its own line holds its paragraph's text bare.
					return walk;
				}
				return carry(visitAll(node.children, inside));
			}
			default:
				return walk;
		}
	}

	visitAll(tree.children, { section: -1, container: null, tabSteps: [] });

	return {
		blocks,
		tables,
		index: {
			headings,
			blocks: blocks.map((block) => ({ text: block.text, section: block.section })),
			tables,
		},
		descriptions: blocks.map((block) => ({
			heading: block.section === -1 ? null : headings[block.section].key,
			nodes: [...block.nodes],
		})),
		positionOf: (key) => positions.get(key),
	};
}

const INLINE_TYPES = new Set<AnyNode["type"]>([
	"text",
	"emphasis",
	"strong",
	"delete",
	"inlineCode",
	"link",
	"image",
	"break",
	"footnoteReference",
]);

function isInline(node: AnyNode): boolean {
	return INLINE_TYPES.has(node.type) || node.type === "component" || node.type === "element";
}
