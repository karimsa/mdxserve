import type { BlockNode, ElementNode, InlineNode } from "../document/schema.js";
import type { DocumentService } from "../document/service.js";
import type { DescriptionNodes } from "./model.js";

/**
 * Parses a spec's descriptions with the document parser, under the document
 * rules (S22). Its diagnostics are dropped: the author of a spec may not be
 * the author of the document. Builtins are dropped too (a `component` node
 * and a `tabs` node), so an explorer cannot nest. Every id is rewritten to
 * `~api-<prefix><n>>` + the parser's id: `~` never starts a slug or an
 * authored id, so none can collide with the document's own ids, and `<n>`
 * counts descriptions, so two descriptions with the same heading do not
 * collide with each other. A table's settings never persist.
 */
export class DescriptionParser {
	private count = 0;

	/** @param prefix Distinguishes the spec's descriptions from the before spec's (`s`, `b`). */
	constructor(
		private readonly parser: DocumentService,
		private readonly prefix: string,
	) {}

	/** @param filePath The spec file's path, so an image in a description resolves next to it. */
	parse(markdown: string, filePath: string): DescriptionNodes | null {
		this.count += 1;
		const idPrefix = `~api-${this.prefix}${this.count}>`;
		const { tree } = this.parser.parse(markdown, filePath);
		const nodes = tree.children.flatMap((node) => block(node, idPrefix));
		return nodes.length > 0 ? nodes : null;
	}
}

function blocks(nodes: BlockNode[], prefix: string): BlockNode[] {
	return nodes.flatMap((node) => block(node, prefix));
}

function inlines(nodes: InlineNode[], prefix: string): InlineNode[] {
	return nodes.flatMap((node) => inline(node, prefix));
}

const INLINE_TYPES = new Set([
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

/** An element's children, which may be blocks or inlines; a component or element is handled alike by both. */
function mixed(nodes: (BlockNode | InlineNode)[], prefix: string): (BlockNode | InlineNode)[] {
	return nodes.flatMap((node): (BlockNode | InlineNode)[] =>
		INLINE_TYPES.has(node.type)
			? inline(node as InlineNode, prefix)
			: block(node as BlockNode, prefix),
	);
}

function element(node: ElementNode, prefix: string): ElementNode {
	return {
		...node,
		id: node.id === null ? null : prefix + node.id,
		children: mixed(node.children, prefix),
	};
}

function inline(node: InlineNode, prefix: string): InlineNode[] {
	switch (node.type) {
		case "component":
			return [];
		case "element":
			return [element(node, prefix)];
		case "emphasis":
		case "strong":
		case "delete":
		case "link":
			return [{ ...node, children: inlines(node.children, prefix) }];
		default:
			return [node];
	}
}

function block(node: BlockNode, prefix: string): BlockNode[] {
	switch (node.type) {
		case "component":
		case "tabs":
			return [];
		case "element":
			return [element(node, prefix)];
		case "section":
			return [
				{
					...node,
					id: prefix + node.id,
					heading: inlines(node.heading, prefix),
					children: blocks(node.children, prefix),
				},
			];
		case "preamble":
			return [{ ...node, id: prefix + node.id, children: blocks(node.children, prefix) }];
		case "paragraph":
			return [{ ...node, children: inlines(node.children, prefix) }];
		case "blockquote":
		case "footnoteDefinition":
			return [{ ...node, children: blocks(node.children, prefix) }];
		case "list":
			return [
				{
					...node,
					items: node.items.map((item) => ({ ...item, children: blocks(item.children, prefix) })),
				},
			];
		case "code":
			return [{ ...node, id: node.id === null ? null : prefix + node.id }];
		case "table":
			return [
				{
					...node,
					id: prefix + node.id,
					persist: false,
					head: node.head.map((cell) => inlines(cell, prefix)),
					rows: node.rows.map((row) => row.map((cell) => inlines(cell, prefix))),
				},
			];
		case "error":
			return [{ ...node, id: prefix + node.id }];
		default:
			return [node];
	}
}
