import { createContext, type ComponentType, type ReactNode } from "react";
import type { InlineNode } from "@mdxserve/client/document/tree-types";
import { visibleText } from "../document/visible-text";
import { byteUnits, formatValue, timeUnits, unitFactor, type Column, type Value } from "./model";
import { roundsToNonZero, UNROUNDED, unitTestPlaces, type TableNumbers } from "./number-display";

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
	/** Show a time or bytes column in `unit`; null puts it back to the automatic unit. */
	| { kind: "unit"; unit: string | null }
	| { kind: "comment" }
	| { kind: "show-comment"; threadIds: readonly string[] }
	/** Opens `children`, a submenu; does nothing itself. */
	| { kind: "submenu" };

export interface CellMenuItem {
	title: string;
	/** A second line: what the item copies or opens. */
	subtitle?: string;
	/** An SF Symbol's name. */
	icon: string;
	/** Shown with a checkmark (the column's current sort order). */
	checked?: boolean;
	/** What VoiceOver calls the item when its title alone says too little ("Automatic unit"). */
	label?: string;
	action: CellMenuAction;
	/** A submenu's items (`action` is then `submenu`). */
	children?: readonly CellMenuItem[];
}

/** Where a link node goes: a Markdown link's `href`, or an HTML anchor's. */
function hrefOf(node: InlineNode): string | null {
	if (node.type === "link") return node.href;
	if (node.type === "element" && node.tag === "a" && typeof node.attrs.href === "string")
		return node.attrs.href;
	return null;
}

/** Each distinct link in `nodes`, in order, with the text it is drawn with. */
function linksOf(
	nodes: readonly InlineNode[],
	footnotes: ReadonlyMap<string, number>,
	found: { href: string; text: string }[] = [],
) {
	for (const node of nodes) {
		const href = hrefOf(node);
		if (href !== null && "children" in node) {
			if (href !== "" && !found.some((link) => link.href === href))
				found.push({
					href,
					text: visibleText(node.children, footnotes).trim() || href,
				});
		} else if ("children" in node && Array.isArray(node.children))
			linksOf(node.children as readonly InlineNode[], footnotes, found);
	}
	return found;
}

/**
 * A value copied in a form of its own: up to 12 significant digits (the table's percent
 * precision, which keeps floating point noise such as 0.30000000000000004 out), no grouping, never
 * in scientific notation, trailing zeros dropped.
 */
const PLAIN_NUMBER = new Intl.NumberFormat("en-US", {
	maximumSignificantDigits: 12,
	useGrouping: false,
});

/**
 * A value converted to another unit, which is only as exact as the division that made it: 6
 * significant digits ("1228.8 KB", not "1228.79980469 KB"), and from a million up every whole
 * digit and no fraction, so a large value keeps its last digits. Whole numbers stay exact.
 */
const CONVERTED_NUMBER = new Intl.NumberFormat("en-US", {
	maximumSignificantDigits: 6,
	useGrouping: false,
});
const WHOLE_NUMBER = new Intl.NumberFormat("en-US", {
	maximumFractionDigits: 0,
	useGrouping: false,
});
function formatConverted(converted: number): string {
	return Math.abs(converted) >= 1_000_000
		? WHOLE_NUMBER.format(converted)
		: CONVERTED_NUMBER.format(converted);
}

/**
 * The time units a duration is copied or shown in, by the name its item spells out. Weeks and
 * years are left out: nobody counts a table's durations in them, and `ms` takes a year as 365.25
 * days.
 */
const TIME_UNIT_NAMES: Record<string, string> = {
	ms: "milliseconds",
	s: "seconds",
	m: "minutes",
	h: "hours",
	d: "days",
};

/**
 * The value's other forms, after the text the cell shows, each with what it is called and
 * whether it is offered even when it copies what an earlier item does: the number as JavaScript
 * writes it (no grouping, no currency sign); for a percent, the percentage as shown without its
 * sign and then the fraction the data holds; for time and bytes, the value in each unit it is
 * something in once rounded to `places` decimal places, smallest first, converted with the
 * table's own factors (`unitFactor`), and always in the column's own unit and the unit the cell
 * is shown in (`shownUnit`), so the precise value and the unit on screen are always there. The
 * column's own unit is the value the data holds; another is rounded (`formatConverted`). None
 * for text.
 */
function rawForms(
	value: number,
	column: Column,
	shownUnit: string | undefined,
	places: number,
): { title: string; text: string; always?: boolean }[] {
	switch (column.type) {
		case "text":
			return [];
		case "time":
		case "bytes": {
			const { type } = column;
			const base = unitFactor(type, column.unit);
			return shownUnits(type).flatMap((unit) => {
				const converted = (value * base) / unitFactor(type, unit);
				if (
					unit !== column.unit &&
					unit !== (shownUnit ?? column.unit) &&
					!roundsToNonZero(converted, places)
				)
					return [];
				return {
					title: `Copy ${unitName(type, unit)}`,
					text: `${unit === column.unit ? PLAIN_NUMBER.format(converted) : formatConverted(converted)} ${unit}`,
					always: true,
				};
			});
		}
		case "percent":
			return [
				{ title: "Copy percentage", text: PLAIN_NUMBER.format(value * 100) },
				{ title: "Copy fraction", text: String(value) },
			];
		default:
			return [{ title: "Copy number", text: String(value) }];
	}
}

/**
 * The menu of a body cell: Copy text (the text the cell shows), the value's other forms
 * (`rawForms`), and Open link and Copy link for each link. Empty (no menu) for a cell that shows
 * nothing. `nodes` are a Markdown cell's inline nodes when the cell draws them, its Copy their
 * `visibleText` (`footnotes` are the document's footnote numbers); `text` is the text a cell
 * draws when its renderer gave plain text (a rounded Markdown number); `unit` is the unit a time
 * or bytes column is shown in; `display` is the reader's Tables settings, which round the text
 * shown and decide which units are offered.
 */
export function cellMenuItems({
	column,
	value,
	unit,
	nodes,
	text,
	footnotes = new Map(),
	display = UNROUNDED,
}: {
	column: Column;
	value: Value;
	unit?: string;
	nodes?: readonly InlineNode[] | null;
	text?: string;
	footnotes?: ReadonlyMap<string, number>;
	display?: TableNumbers;
}): CellMenuItem[] {
	const shown = (
		nodes
			? visibleText(nodes, footnotes)
			: (text ?? (value === null ? "" : formatValue(value, column, unit, display)))
	).trim();
	if (shown === "") return [];
	const items: CellMenuItem[] = [
		{
			title: "Copy text",
			subtitle: shown,
			icon: "doc.on.doc",
			action: { kind: "copy", text: shown },
		},
	];
	// Each form once: one that copies what an earlier item copies is left out.
	for (const form of typeof value === "number"
		? rawForms(value, column, unit, unitTestPlaces(display))
		: []) {
		if (
			!form.always &&
			items.some((item) => item.action.kind === "copy" && item.action.text === form.text)
		)
			continue;
		items.push({
			title: form.title,
			subtitle: form.text,
			icon: "number",
			action: { kind: "copy", text: form.text },
		});
	}
	for (const link of nodes ? linksOf(nodes, footnotes) : []) {
		items.push(
			{
				title: "Open link",
				subtitle: link.text,
				icon: "safari",
				action: { kind: "open", href: link.href },
			},
			{
				title: "Copy link",
				subtitle: link.href,
				icon: "link",
				action: { kind: "copy", text: link.href },
			},
		);
	}
	return items;
}

/** What a unit is called where it is shown: "seconds", "bytes", "KB". */
export function unitName(type: "time" | "bytes", unit: string): string {
	if (type === "time") return TIME_UNIT_NAMES[unit] ?? unit;
	return unit === "B" ? "bytes" : unit;
}

/**
 * The display units a header offers: every time unit a duration is copied in (milliseconds to
 * days), every byte unit.
 */
function shownUnits(type: "time" | "bytes"): string[] {
	return type === "time" ? timeUnits.filter((unit) => unit in TIME_UNIT_NAMES) : byteUnits;
}

/**
 * The menu of a header cell: Copy text (`shown`, the text the header draws; none when that is
 * empty) and the sort orders, the current one checked, with Clear sort when the column is sorted.
 * A time or bytes column (`unit`) then offers Change unit, whose subtitle is the unit shown now
 * ("Automatic: seconds", or the reader's "Minutes"), with a submenu of Automatic (its subtitle the
 * unit the automatic rule gives now) and Show in each unit, the reader's pick checked, or
 * Automatic when there is none. A tap still cycles the sort.
 */
export function headerMenuItems(
	shown: string,
	sort: { descending: boolean } | null,
	unit?: { type: "time" | "bytes"; picked: string | null; automatic: string },
): CellMenuItem[] {
	const items: CellMenuItem[] = [];
	if (shown !== "")
		items.push({
			title: "Copy text",
			subtitle: shown,
			icon: "doc.on.doc",
			action: { kind: "copy", text: shown },
		});
	items.push(
		{
			title: "Sort ascending",
			icon: "arrow.up",
			checked: sort !== null && !sort.descending,
			action: { kind: "sort", descending: false },
		},
		{
			title: "Sort descending",
			icon: "arrow.down",
			checked: sort?.descending === true,
			action: { kind: "sort", descending: true },
		},
	);
	if (sort !== null)
		items.push({ title: "Clear sort", icon: "xmark", action: { kind: "sort", descending: null } });
	if (unit) {
		const automatic = unitName(unit.type, unit.automatic);
		const picked = unit.picked === null ? null : unitName(unit.type, unit.picked);
		items.push({
			title: "Change unit",
			subtitle:
				picked === null
					? `Automatic: ${automatic}`
					: `${picked[0].toUpperCase()}${picked.slice(1)}`,
			icon: "ruler",
			action: { kind: "submenu" },
			children: [
				{
					title: "Automatic",
					subtitle: `Now ${automatic}`,
					label: `Automatic unit, now ${automatic}`,
					icon: "wand.and.stars",
					checked: unit.picked === null,
					action: { kind: "unit", unit: null },
				},
				...shownUnits(unit.type).map((choice) => ({
					title: `Show in ${unitName(unit.type, choice)}`,
					icon: "ruler",
					checked: unit.picked === choice,
					action: { kind: "unit", unit: choice } as const,
				})),
			],
		});
	}
	return items;
}

/** A cell of a table, as the document tree numbers it (`@mdxserve/shared/cell-anchor`). */
export interface CellPlace {
	table: string;
	row: number | null;
	column: number;
	written: boolean;
}

export interface CellMenuProps {
	/** The menu's items, as the table computed them. */
	items: readonly CellMenuItem[];
	/** Runs an item the table handles (copy, sort); the app opens links and comments itself. */
	onAction: (action: CellMenuAction) => void;
	/**
	 * Which cell this is, for Comment and its highlight: the table's id, the row's index in the
	 * table's data (null for the header), the column's index; `written` when the cell draws its
	 * Markdown text as written (what a comment anchored by text takes, on an older server).
	 */
	cell: CellPlace;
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
