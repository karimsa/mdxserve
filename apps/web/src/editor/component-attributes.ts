import { fromMarkdown } from "mdast-util-from-markdown";
import { mdxFromMarkdown } from "mdast-util-mdx";
import { mdxjs } from "micromark-extension-mdxjs";
import type { MdxJsxAttribute, MdxJsxFlowElement } from "mdast-util-mdx";

/** An attribute's value: text, `{null}`, or `undefined` when the element does not have it. */
export type AttributeValue = string | null | undefined;

interface ParsedElement {
	element: MdxJsxFlowElement;
	attributes: MdxJsxAttribute[];
}

function parseElement(source: string, name: string): ParsedElement | null {
	try {
		const tree = fromMarkdown(source, {
			extensions: [mdxjs()],
			mdastExtensions: [mdxFromMarkdown()],
		});
		const element = tree.children[0];
		if (tree.children.length !== 1 || element?.type !== "mdxJsxFlowElement") return null;
		if (element.name !== name) return null;
		const attributes: MdxJsxAttribute[] = [];
		for (const attribute of element.attributes) {
			// A spread (`{...props}`) could set any attribute, so the form cannot say what is set.
			if (attribute.type !== "mdxJsxAttribute") return null;
			attributes.push(attribute);
		}
		return { element, attributes };
	} catch {
		return null;
	}
}

/** Null for a value a form cannot show: an expression other than a string or `null`. */
function literalValue(attribute: MdxJsxAttribute): { value: string | null } | null {
	const value = attribute.value;
	if (typeof value === "string") return { value };
	if (value === null || value === undefined) return null;
	try {
		const parsed: unknown = JSON.parse(value.value);
		return typeof parsed === "string" || parsed === null ? { value: parsed } : null;
	} catch {
		return null;
	}
}

/**
 * The named attributes of a block that is one `<name … />` element, each as its text, `null`
 * for `{null}` or `undefined` when absent. Null when the source is anything else, or one of
 * the attributes holds something a form cannot show (a number, a JavaScript expression).
 */
export function readAttributes<Name extends string>(
	source: string,
	name: string,
	names: readonly Name[],
): Record<Name, AttributeValue> | null {
	const parsed = parseElement(source, name);
	if (!parsed) return null;
	const values = {} as Record<Name, AttributeValue>;
	for (const attributeName of names) {
		const attribute = parsed.attributes.find((candidate) => candidate.name === attributeName);
		if (!attribute) {
			values[attributeName] = undefined;
			continue;
		}
		const literal = literalValue(attribute);
		if (!literal) return null;
		values[attributeName] = literal.value;
	}
	return values;
}

function writeAttribute(name: string, value: string | null): string {
	if (value === null) return `${name}={null}`;
	return /["\n\\{}]/.test(value) ? `${name}={${JSON.stringify(value)}}` : `${name}="${value}"`;
}

/**
 * The source with those attributes set, added (after the last attribute) or, for `undefined`,
 * removed. Every other byte stays as written. Null when the source is not one `<name … />`.
 */
export function writeAttributes(
	source: string,
	name: string,
	changes: Readonly<Record<string, AttributeValue>>,
): string | null {
	const parsed = parseElement(source, name);
	const start = parsed?.element.position?.start.offset;
	if (!parsed || start === undefined) return null;
	const edits: { from: number; to: number; text: string }[] = [];
	const added: string[] = [];
	for (const [attributeName, value] of Object.entries(changes)) {
		const attribute = parsed.attributes.find((candidate) => candidate.name === attributeName);
		if (!attribute) {
			if (value !== undefined) added.push(` ${writeAttribute(attributeName, value)}`);
			continue;
		}
		const from = attribute.position?.start.offset;
		const to = attribute.position?.end.offset;
		if (from === undefined || to === undefined) return null;
		if (value !== undefined) {
			edits.push({ from, to, text: writeAttribute(attributeName, value) });
			continue;
		}
		// Take the white space before it too, so no gap is left behind.
		const gap = source.slice(0, from).match(/\s*$/)![0].length;
		edits.push({ from: from - gap, to, text: "" });
	}
	if (added.length > 0) {
		const last = parsed.attributes.at(-1)?.position?.end.offset;
		const insertAt = last ?? start + 1 + name.length;
		edits.push({ from: insertAt, to: insertAt, text: added.join("") });
	}
	// Back to front, so earlier offsets stay valid.
	edits.sort((first, second) => second.from - first.from);
	let result = source;
	for (const edit of edits) result = result.slice(0, edit.from) + edit.text + result.slice(edit.to);
	return result;
}
