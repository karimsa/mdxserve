import { createContext, type ComponentType, type ReactNode } from "react";
import type { InlineNode } from "@mdxserve/client/document/tree-types";
import { textOf } from "../document/text-runs";
import { formatValue, type Column, type Value } from "./model";

/*
 * The menu a touch and hold on a table cell raises in the app: it acts on the whole cell. What
 * it offers depends only on the cell's column, its value and, for a Markdown cell, its inline
 * nodes; this file decides that, and the app's `CellMenuContext` component shows it (the system
 * context menu in the development build, an action sheet elsewhere). The web never imports it.
 */

/** What choosing an item does. */
export type CellMenuAction =
	| { kind: "copy"; text: string }
	| { kind: "open"; href: string }
	| { kind: "sort"; descending: boolean | null }
	| { kind: "comment" }
	| { kind: "show-comment"; threadIds: readonly string[] };

export interface CellMenuItem {
	title: string;
	/** A second line: what the item copies or opens. */
	subtitle?: string;
	/** An SF Symbol's name. */
	icon: string;
	/** Shown with a checkmark (the column's current sort order). */
	checked?: boolean;
	action: CellMenuAction;
}

/** The text a Markdown cell's `Text` shows for `nodes`: runs of whitespace as one space, code as written. */
function shownText(nodes: readonly InlineNode[]): string {
	let text = "";
	for (const node of nodes) {
		switch (node.type) {
			case "text":
				text += textOf(node.value);
				break;
			case "inlineCode":
				text += node.value;
				break;
			case "emphasis":
			case "strong":
			case "delete":
			case "link":
			case "element":
				text += shownText(node.children as readonly InlineNode[]);
				break;
			case "component":
				// An inline builtin (`<Kbd children="Enter" />`) draws a string `children` prop.
				if (node.children.length > 0) text += shownText(node.children as readonly InlineNode[]);
				else if (typeof node.props.children === "string") text += node.props.children;
				break;
			default:
				break;
		}
	}
	return text;
}

/** Where a link node goes: a Markdown link's `href`, or an HTML anchor's. */
function hrefOf(node: InlineNode): string | null {
	if (node.type === "link") return node.href;
	if (node.type === "element" && node.tag === "a" && typeof node.attrs.href === "string")
		return node.attrs.href;
	return null;
}

/** Each distinct link in `nodes`, in order, with the text it is drawn with. */
function linksOf(nodes: readonly InlineNode[], found: { href: string; text: string }[] = []) {
	for (const node of nodes) {
		const href = hrefOf(node);
		if (href !== null && "children" in node) {
			if (href !== "" && !found.some((link) => link.href === href))
				found.push({
					href,
					text: shownText(node.children as readonly InlineNode[]).trim() || href,
				});
		} else if ("children" in node && Array.isArray(node.children))
			linksOf(node.children as readonly InlineNode[], found);
	}
	return found;
}

/** A percent as the table shows it (`formatValue`: 12 significant digits), without grouping or the sign. */
const PERCENT_NUMBER = new Intl.NumberFormat("en-US", {
	maximumSignificantDigits: 12,
	useGrouping: false,
});

/**
 * The value's other forms, after the text the cell shows, each with what it is called: the
 * number as JavaScript writes it (no grouping, no currency sign); for a percent, the percentage
 * as shown without its sign and then the fraction the data holds; for time and bytes, the value
 * in its column's own unit. None for text.
 */
function rawForms(value: number, column: Column): { title: string; text: string }[] {
	switch (column.type) {
		case "text":
			return [];
		case "time":
		case "bytes":
			return [{ title: `Copy in ${column.unit}`, text: `${String(value)} ${column.unit}` }];
		case "percent":
			return [
				{ title: "Copy Number", text: PERCENT_NUMBER.format(value * 100) },
				{ title: "Copy Fraction", text: String(value) },
			];
		default:
			return [{ title: "Copy Number", text: String(value) }];
	}
}

/**
 * The menu of a body cell: Copy (the text the cell shows), the value's other forms where they
 * differ from it (`rawForms`), and Open Link and Copy Link for each link. Empty (no menu) for a cell that shows
 * nothing. `nodes` are a Markdown cell's inline nodes when the cell draws them; `unit` is the
 * unit a time or bytes column is shown in.
 */
export function cellMenuItems({
	column,
	value,
	unit,
	nodes,
}: {
	column: Column;
	value: Value;
	unit?: string;
	nodes?: readonly InlineNode[] | null;
}): CellMenuItem[] {
	const shown = (
		nodes ? shownText(nodes) : value === null ? "" : formatValue(value, column, unit)
	).trim();
	if (shown === "") return [];
	const items: CellMenuItem[] = [
		{ title: "Copy", subtitle: shown, icon: "doc.on.doc", action: { kind: "copy", text: shown } },
	];
	// Each form once: one that copies what an earlier item copies is left out.
	for (const form of typeof value === "number" ? rawForms(value, column) : []) {
		if (items.some((item) => item.action.kind === "copy" && item.action.text === form.text))
			continue;
		items.push({
			title: form.title,
			subtitle: form.text,
			icon: "number",
			action: { kind: "copy", text: form.text },
		});
	}
	for (const link of nodes ? linksOf(nodes) : []) {
		items.push(
			{
				title: "Open Link",
				subtitle: link.text,
				icon: "safari",
				action: { kind: "open", href: link.href },
			},
			{
				title: "Copy Link",
				subtitle: link.href,
				icon: "link",
				action: { kind: "copy", text: link.href },
			},
		);
	}
	return items;
}

/**
 * The menu of a header cell: Copy (the column's name) and the sort orders, the current one
 * checked, with Clear Sort when the column is sorted. A tap still cycles the sort.
 */
export function headerMenuItems(
	label: string,
	sort: { descending: boolean } | null,
): CellMenuItem[] {
	const items: CellMenuItem[] = [
		{ title: "Copy", subtitle: label, icon: "doc.on.doc", action: { kind: "copy", text: label } },
		{
			title: "Sort Ascending",
			icon: "arrow.up",
			checked: sort !== null && !sort.descending,
			action: { kind: "sort", descending: false },
		},
		{
			title: "Sort Descending",
			icon: "arrow.down",
			checked: sort?.descending === true,
			action: { kind: "sort", descending: true },
		},
	];
	if (sort !== null)
		items.push({ title: "Clear Sort", icon: "xmark", action: { kind: "sort", descending: null } });
	return items;
}

export interface CellMenuProps {
	/** The menu's items, as the table computed them. */
	items: readonly CellMenuItem[];
	/** Runs an item the table handles (copy, sort); the app opens links and comments itself. */
	onAction: (action: CellMenuAction) => void;
	/** A Markdown cell whose text the web anchors as shown: its inline nodes, the key of its block for Comment. */
	block?: object;
	/** A header cell: what VoiceOver calls it, and what activating it does (sort). */
	header?: { label: string; onActivate: () => void };
	/** The cell's box, which the menu lifts. */
	children: ReactNode;
}

/**
 * The app's cell menu, set only in the app (the system context menu in the development build,
 * an action sheet in Expo Go). Null, as on the web and in the tests, gives cells no menu.
 */
export const CellMenuContext = createContext<ComponentType<CellMenuProps> | null>(null);
