import type { Paragraph, Parent, PhrasingContent, Root, RootContent } from "mdast";
import type { MdxJsxFlowElement, MdxJsxTextElement } from "mdast-util-mdx";
import type { Position } from "unist";

/** Inline node types: a run of them directly inside a flow `<p>` is one paragraph. */
const PHRASING_TYPES = new Set([
	"text",
	"emphasis",
	"strong",
	"delete",
	"inlineCode",
	"break",
	"link",
	"linkReference",
	"image",
	"imageReference",
	"footnoteReference",
	"mdxJsxTextElement",
	"mdxTextExpression",
	"html",
]);

/** Lowercase elements that hold blocks: on a line of their own inside a `<p>`, they stay blocks. */
const BLOCK_ELEMENTS = new Set(["details", "summary", "table", "thead", "tbody", "tr", "th", "td"]);

/**
 * Turn every `<p>` element `restrictTree` kept into Markdown paragraphs, so a
 * GitHub-style README's `<p align="center">` block of a logo and badges reads
 * as one paragraph rather than an error. Mutates `tree`.
 *
 * - A `<p>` on lines of its own becomes one paragraph of its inline content:
 *   the paragraphs in it, inline content directly in it, and the inline
 *   elements (`<img>`, `<a>`, `<br>`, …) written on lines of their own, joined
 *   by a space. A block in it (a list, a builtin, `<details>`) stays a block
 *   between paragraphs. When that leaves one paragraph, it takes the whole
 *   `<p>`'s position.
 * - A `<p>` inside a line of text is replaced by its children, in place.
 *
 * Returns each paragraph that is one because of a `<p>`: `unravelJsxParagraphs`
 * leaves those as paragraphs even when they hold only inline JSX, so badges
 * written as `<a><img /></a>` stay on one line.
 */
export function paragraphElements(tree: Root): Set<Paragraph> {
	const kept = new Set<Paragraph>();

	/** Rewrite `parent`'s children; true when one of them was an inline `<p>`. */
	function visit(parent: Parent): boolean {
		let unwrapped = false;
		const next: RootContent[] = [];
		for (const child of parent.children as RootContent[]) {
			if (
				(child.type === "mdxJsxFlowElement" || child.type === "mdxJsxTextElement") &&
				child.name === "p"
			) {
				visit(child);
				if (child.type === "mdxJsxTextElement") {
					next.push(...(child.children as RootContent[]));
					unwrapped = true;
				} else {
					next.push(...paragraphsOf(child));
				}
				continue;
			}
			if ("children" in child && visit(child as Parent) && child.type === "paragraph") {
				kept.add(child);
			}
			next.push(child);
		}
		parent.children = next as Parent["children"];
		return unwrapped;
	}

	function paragraphsOf(element: MdxJsxFlowElement): RootContent[] {
		const result: RootContent[] = [];
		let run: PhrasingContent[] = [];
		let first: Position | undefined;
		let last: Position | undefined;
		const add = (content: readonly PhrasingContent[], position: Position | undefined) => {
			if (content.every(isBlank)) return;
			// Separate lines of a `<p>` read as one line, as in HTML.
			if (run.length > 0) run.push({ type: "text", value: " " });
			run.push(...content);
			first ??= position;
			last = position ?? last;
		};
		const flush = () => {
			if (run.length > 0) {
				const paragraph: Paragraph = {
					type: "paragraph",
					children: run,
					...(first && last ? { position: { start: first.start, end: last.end } } : {}),
				};
				kept.add(paragraph);
				result.push(paragraph);
			}
			run = [];
			first = undefined;
			last = undefined;
		};
		for (const child of element.children as RootContent[]) {
			if (PHRASING_TYPES.has(child.type)) {
				add([child as PhrasingContent], child.position);
			} else if (child.type === "paragraph") {
				add(child.children, child.position);
			} else if (child.type === "mdxJsxFlowElement" && isInlineElement(child.name)) {
				// An `<img>` or `<a>` on a line of its own inside a `<p>` is still inline.
				add([toInline(child)], child.position);
			} else {
				flush();
				result.push(child);
			}
		}
		flush();
		if (result.length === 1 && result[0].type === "paragraph" && element.position) {
			result[0].position = element.position;
		}
		return result;
	}

	visit(tree);
	return kept;
}

function isBlank(node: PhrasingContent): boolean {
	return node.type === "text" && node.value.trim() === "";
}

/** A lowercase element that sits inside a line of text, such as `img`, `a` or `br`. */
function isInlineElement(name: string | null): boolean {
	return name !== null && /^[a-z]/.test(name) && !BLOCK_ELEMENTS.has(name);
}

/** A flow element as the inline element it is inside a `<p>`, its own content inline too. */
function toInline(element: MdxJsxFlowElement): MdxJsxTextElement {
	const children: PhrasingContent[] = [];
	for (const child of element.children as RootContent[]) {
		if (child.type === "paragraph") children.push(...child.children);
		else if (child.type === "mdxJsxFlowElement" && isInlineElement(child.name))
			children.push(toInline(child));
		else if (PHRASING_TYPES.has(child.type)) children.push(child as PhrasingContent);
	}
	return { ...element, type: "mdxJsxTextElement", children };
}
