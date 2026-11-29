import { describe, expect, it } from "@jest/globals";
import type { InlineNode } from "@mdxserve/client/document/tree-types";
import {
	cellMenuItems,
	headerMenuItems,
	type CellMenuItem,
} from "@mdxserve/ui/data-table/cell-menu";
import type { Column } from "@mdxserve/ui/data-table/model";

const text = (value: string): InlineNode => ({ type: "text", value });

/** Each item as "Title: what it copies or opens". */
function listed(items: CellMenuItem[]): string[] {
	return items.map((item) => `${item.title}: ${item.subtitle ?? ""}`);
}

const column = <Type extends Column["type"]>(type: Type, extra: object = {}) =>
	({ key: "k", label: "Label", type, ...extra }) as Column;

describe("cellMenuItems for the builtin's columns", () => {
	it("copies text as shown, and nothing else", () => {
		expect(listed(cellMenuItems({ column: column("text"), value: "Gamma ray" }))).toEqual([
			"Copy: Gamma ray",
		]);
	});

	it("adds a number's raw form only when grouping makes it differ", () => {
		expect(listed(cellMenuItems({ column: column("number"), value: 1234.5 }))).toEqual([
			"Copy: 1,234.5",
			"Copy Number: 1234.5",
		]);
		expect(listed(cellMenuItems({ column: column("number"), value: 42 }))).toEqual(["Copy: 42"]);
	});

	it("copies currency as shown and as a number", () => {
		expect(
			listed(cellMenuItems({ column: column("currency", { currency: "USD" }), value: 1234.5 })),
		).toEqual(["Copy: $1,234.50", "Copy Number: 1234.5"]);
		expect(
			listed(cellMenuItems({ column: column("currency", { currency: "USD" }), value: -3 })),
		).toEqual(["Copy: -$3.00", "Copy Number: -3"]);
	});

	it("copies a percent as shown, as the number shown without the sign, and as the fraction", () => {
		const percent = column("percent");
		expect(listed(cellMenuItems({ column: percent, value: 0.15 }))).toEqual([
			"Copy: 15%",
			"Copy Number: 15",
			"Copy Fraction: 0.15",
		]);
		expect(listed(cellMenuItems({ column: percent, value: 0.125 }))).toEqual([
			"Copy: 12.5%",
			"Copy Number: 12.5",
			"Copy Fraction: 0.125",
		]);
		expect(listed(cellMenuItems({ column: percent, value: -0.15 }))).toEqual([
			"Copy: -15%",
			"Copy Number: -15",
			"Copy Fraction: -0.15",
		]);
		// Shown rounded to 12 digits: the number is the shown one, the fraction keeps every digit.
		expect(listed(cellMenuItems({ column: percent, value: 0.123456789012345 }))).toEqual([
			"Copy: 12.3456789012%",
			"Copy Number: 12.3456789012",
			"Copy Fraction: 0.123456789012345",
		]);
		// No grouping in the number; a form equal to an earlier one is left out.
		expect(listed(cellMenuItems({ column: percent, value: 1500 }))).toEqual([
			"Copy: 150,000%",
			"Copy Number: 150000",
			"Copy Fraction: 1500",
		]);
		expect(listed(cellMenuItems({ column: percent, value: 0 }))).toEqual([
			"Copy: 0%",
			"Copy Number: 0",
		]);
	});

	it("copies time and bytes as shown, in the reader's unit, and in the column's own unit", () => {
		expect(
			listed(cellMenuItems({ column: column("time", { unit: "ms" }), value: 1500, unit: "s" })),
		).toEqual(["Copy: 1.5 s", "Copy in ms: 1500 ms"]);
		expect(listed(cellMenuItems({ column: column("bytes", { unit: "B" }), value: 512 }))).toEqual([
			"Copy: 512 B",
		]);
	});

	it("has no menu for an empty cell", () => {
		expect(cellMenuItems({ column: column("number"), value: null })).toEqual([]);
		expect(cellMenuItems({ column: column("text"), value: "", nodes: [] })).toEqual([]);
	});
});

describe("cellMenuItems for a Markdown cell", () => {
	it("copies the shown text without markup, and opens and copies each link", () => {
		const nodes: InlineNode[] = [
			{ type: "strong", children: [text("Alpha")] },
			text("  on\n"),
			{ type: "link", href: "https://example.com/", title: null, children: [text("the site")] },
			text(" with "),
			{ type: "inlineCode", value: "a  b" },
			{ type: "link", href: "https://example.com/", title: null, children: [text("again")] },
		];
		const items = cellMenuItems({ column: column("text"), value: "ignored", nodes });
		expect(listed(items)).toEqual([
			"Copy: Alpha on the site with a  bagain",
			"Open Link: the site",
			"Copy Link: https://example.com/",
		]);
		expect(items.map((item) => item.icon)).toEqual(["doc.on.doc", "safari", "link"]);
		expect(items[1].action).toEqual({ kind: "open", href: "https://example.com/" });
	});

	it("copies an inline builtin's literal children, as the renderer draws them", () => {
		const kbd = {
			type: "component",
			id: null,
			name: "Kbd",
			props: { children: "Enter" },
			children: [],
		};
		expect(
			listed(
				cellMenuItems({
					column: column("text"),
					value: "",
					nodes: [text("Press "), kbd as unknown as InlineNode],
				}),
			),
		).toEqual(["Copy: Press Enter"]);
		expect(
			listed(
				cellMenuItems({ column: column("text"), value: "", nodes: [kbd as unknown as InlineNode] }),
			),
		).toEqual(["Copy: Enter"]);
	});

	it("opens and copies an HTML anchor's link as a Markdown link's", () => {
		const anchor = {
			type: "element",
			id: null,
			tag: "a",
			attrs: { href: "https://example.com/a" },
			children: [text("Example")],
		} as unknown as InlineNode;
		expect(listed(cellMenuItems({ column: column("text"), value: "", nodes: [anchor] }))).toEqual([
			"Copy: Example",
			"Open Link: Example",
			"Copy Link: https://example.com/a",
		]);
	});

	it("copies explicit line breaks as new lines, as the cell draws them", () => {
		const br = { type: "element", id: null, tag: "br", attrs: {}, children: [] };
		expect(
			cellMenuItems({
				column: column("text"),
				value: "",
				nodes: [text("Alice"), br as unknown as InlineNode, text("Bob")],
			})[0].action,
		).toEqual({ kind: "copy", text: "Alice\nBob" });
		expect(
			cellMenuItems({
				column: column("text"),
				value: "",
				nodes: [text("Alice"), { type: "break" }, text("Bob")],
			})[0].action,
		).toEqual({ kind: "copy", text: "Alice\nBob" });
	});

	it("copies a footnote reference as its drawn number", () => {
		const nodes: InlineNode[] = [text("Cited"), { type: "footnoteReference", label: "a" }];
		expect(
			listed(
				cellMenuItems({
					column: column("text"),
					value: "",
					nodes,
					footnotes: new Map([["a", 2]]),
				}),
			),
		).toEqual(["Copy: Cited[2]"]);
		expect(listed(cellMenuItems({ column: column("text"), value: "", nodes }))).toEqual([
			"Copy: Cited[?]",
		]);
	});

	it("offers a typed cell's other forms beside its own text", () => {
		expect(
			listed(cellMenuItems({ column: column("percent"), value: 0.125, nodes: [text("12.5%")] })),
		).toEqual(["Copy: 12.5%", "Copy Number: 12.5", "Copy Fraction: 0.125"]);
		expect(
			listed(cellMenuItems({ column: column("number"), value: 42, nodes: [text("42")] })),
		).toEqual(["Copy: 42"]);
	});
});

describe("headerMenuItems", () => {
	it("copies the column's name and sorts, the current order checked", () => {
		expect(
			headerMenuItems("Count", null).map((item) => [item.title, item.checked ?? false]),
		).toEqual([
			["Copy", false],
			["Sort Ascending", false],
			["Sort Descending", false],
		]);
		expect(
			headerMenuItems("Count", { descending: true }).map((item) => [
				item.title,
				item.checked ?? false,
			]),
		).toEqual([
			["Copy", false],
			["Sort Ascending", false],
			["Sort Descending", true],
			["Clear Sort", false],
		]);
		expect(headerMenuItems("Count", null)[0].action).toEqual({ kind: "copy", text: "Count" });
	});

	it("has no Copy for a header that shows no text, and still sorts", () => {
		expect(headerMenuItems("", null).map((item) => item.title)).toEqual([
			"Sort Ascending",
			"Sort Descending",
		]);
	});
});
