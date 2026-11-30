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
			"Copy text: Gamma ray",
		]);
	});

	it("adds a number's raw form only when grouping makes it differ", () => {
		expect(listed(cellMenuItems({ column: column("number"), value: 1234.5 }))).toEqual([
			"Copy text: 1,234.5",
			"Copy number: 1234.5",
		]);
		expect(listed(cellMenuItems({ column: column("number"), value: 42 }))).toEqual([
			"Copy text: 42",
		]);
	});

	it("copies currency as shown and as a number", () => {
		expect(
			listed(cellMenuItems({ column: column("currency", { currency: "USD" }), value: 1234.5 })),
		).toEqual(["Copy text: $1,234.50", "Copy number: 1234.5"]);
		expect(
			listed(cellMenuItems({ column: column("currency", { currency: "USD" }), value: -3 })),
		).toEqual(["Copy text: -$3.00", "Copy number: -3"]);
	});

	it("copies a percent as shown, as the number shown without the sign, and as the fraction", () => {
		const percent = column("percent");
		expect(listed(cellMenuItems({ column: percent, value: 0.15 }))).toEqual([
			"Copy text: 15%",
			"Copy percentage: 15",
			"Copy fraction: 0.15",
		]);
		expect(listed(cellMenuItems({ column: percent, value: 0.125 }))).toEqual([
			"Copy text: 12.5%",
			"Copy percentage: 12.5",
			"Copy fraction: 0.125",
		]);
		expect(listed(cellMenuItems({ column: percent, value: -0.15 }))).toEqual([
			"Copy text: -15%",
			"Copy percentage: -15",
			"Copy fraction: -0.15",
		]);
		// Shown rounded to 12 digits: the number is the shown one, the fraction keeps every digit.
		expect(listed(cellMenuItems({ column: percent, value: 0.123456789012345 }))).toEqual([
			"Copy text: 12.3456789012%",
			"Copy percentage: 12.3456789012",
			"Copy fraction: 0.123456789012345",
		]);
		// No grouping in the number; a form equal to an earlier one is left out.
		expect(listed(cellMenuItems({ column: percent, value: 1500 }))).toEqual([
			"Copy text: 150,000%",
			"Copy percentage: 150000",
			"Copy fraction: 1500",
		]);
		expect(listed(cellMenuItems({ column: percent, value: 0 }))).toEqual([
			"Copy text: 0%",
			"Copy percentage: 0",
		]);
	});

	it("copies a duration as shown and in each unit it is something in at 2 places, spelled out, smallest first", () => {
		expect(
			listed(cellMenuItems({ column: column("time", { unit: "ms" }), value: 1500, unit: "s" })),
		).toEqual([
			"Copy text: 1.5 s",
			"Copy milliseconds: 1500 ms",
			"Copy seconds: 1.5 s",
			// 0.025 m rounds to 0.03; hours and days round to 0.
			"Copy minutes: 0.025 m",
		]);
		// A column in seconds converts from seconds.
		expect(
			listed(cellMenuItems({ column: column("time", { unit: "s" }), value: 90 })).slice(1, 4),
		).toEqual(["Copy milliseconds: 90000 ms", "Copy seconds: 90 s", "Copy minutes: 1.5 m"]);
	});

	it("copies a size as shown and in each unit it is something in, by the table's own factor", () => {
		expect(listed(cellMenuItems({ column: column("bytes", { unit: "B" }), value: 1536 }))).toEqual([
			"Copy text: 1,536 B",
			"Copy bytes: 1536 B",
			"Copy KB: 1.5 KB",
		]);
	});

	it("rounds a value converted to another unit to 6 significant digits, keeping whole numbers whole", () => {
		const bytes = column("bytes", { unit: "B" });
		expect(listed(cellMenuItems({ column: bytes, value: 1_258_291, unit: "MB" }))).toEqual([
			"Copy text: 1.2 MB",
			"Copy bytes: 1258291 B",
			"Copy KB: 1228.8 KB",
			"Copy MB: 1.2 MB",
		]);
		// From a million up, every whole digit stays and the fraction goes.
		expect(
			listed(cellMenuItems({ column: bytes, value: 1_234_567_891 })).filter((line) =>
				line.startsWith("Copy KB"),
			),
		).toEqual(["Copy KB: 1205633 KB"]);
		// The column's own unit is the value the data holds, unrounded.
		expect(
			cellMenuItems({ column: column("bytes", { unit: "KB" }), value: 1228.7998 })
				.map((item) => item.subtitle)
				.slice(1),
		).toEqual(["1258291 B", "1228.7998 KB", "1.2 MB"]);
	});

	it("tests the units at the reader's places, and always offers the column's unit and the one shown", () => {
		const time = column("time", { unit: "ms" });
		const titles = (places: number, round = true) =>
			cellMenuItems({ column: time, value: 1500, unit: "s", display: { round, places } }).map(
				(item) => item.title,
			);
		expect(titles(4)).toEqual([
			"Copy text",
			"Copy milliseconds",
			"Copy seconds",
			"Copy minutes",
			"Copy hours",
		]);
		expect(titles(6)).toContain("Copy days");
		// Rounding off: units are tested at 2 places, whatever places are chosen.
		expect(titles(6, false)).toEqual(titles(2));
		// 1 ms in a column of hours: the hours and the shown milliseconds stay, the rest round to 0.
		expect(
			cellMenuItems({
				column: column("time", { unit: "h" }),
				value: 1 / 3_600_000,
				unit: "ms",
				display: { round: true, places: 2 },
			}).map((item) => item.subtitle),
		).toEqual(["1 ms", "1 ms", "0.000000277777777778 h"]);
	});

	it("copies the rounded text the cell shows, and the precise value in its units", () => {
		const on = { round: true, places: 2 };
		expect(
			listed(cellMenuItems({ column: column("number"), value: 3.14159, display: on })),
		).toEqual(["Copy text: 3.14", "Copy number: 3.14159"]);
		expect(
			listed(
				cellMenuItems({
					column: column("time", { unit: "ms" }),
					value: 1234,
					unit: "s",
					display: on,
				}),
			),
		).toEqual([
			"Copy text: 1.23 s",
			"Copy milliseconds: 1234 ms",
			"Copy seconds: 1.234 s",
			"Copy minutes: 0.0205667 m",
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
			"Copy text: Alpha on the site with a  bagain",
			"Open link: the site",
			"Copy link: https://example.com/",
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
		).toEqual(["Copy text: Press Enter"]);
		expect(
			listed(
				cellMenuItems({ column: column("text"), value: "", nodes: [kbd as unknown as InlineNode] }),
			),
		).toEqual(["Copy text: Enter"]);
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
			"Copy text: Example",
			"Open link: Example",
			"Copy link: https://example.com/a",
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
		).toEqual(["Copy text: Cited[2]"]);
		expect(listed(cellMenuItems({ column: column("text"), value: "", nodes }))).toEqual([
			"Copy text: Cited[?]",
		]);
	});

	it("offers a typed cell's other forms beside its own text", () => {
		expect(
			listed(cellMenuItems({ column: column("percent"), value: 0.125, nodes: [text("12.5%")] })),
		).toEqual(["Copy text: 12.5%", "Copy percentage: 12.5", "Copy fraction: 0.125"]);
		expect(
			listed(cellMenuItems({ column: column("number"), value: 42, nodes: [text("42")] })),
		).toEqual(["Copy text: 42"]);
	});
});

describe("every item's title", () => {
	it("is in sentence case: only its first letter capitalized, besides a size's unit", () => {
		const nodes: InlineNode[] = [
			{ type: "link", href: "https://example.com/", title: null, children: [text("site")] },
		];
		const all = [
			...cellMenuItems({
				column: column("percent"),
				value: 0.125,
				nodes: [text("12.5%"), ...nodes],
			}),
			...cellMenuItems({ column: column("time", { unit: "ms" }), value: 1500 }),
			...cellMenuItems({ column: column("bytes", { unit: "B" }), value: 1536 }),
			...cellMenuItems({ column: column("currency", { currency: "USD" }), value: 3 }),
			...headerMenuItems("Count", { descending: false }),
		];
		for (const item of all) {
			const [first, ...rest] = item.title.split(" ");
			expect(first).toMatch(/^[A-Z][a-z]*$/);
			for (const word of rest) expect(word).toMatch(/^(?:[a-z]+|[KMGTP]B)$/);
		}
	});
});

describe("headerMenuItems", () => {
	it("copies the column's name and sorts, the current order checked", () => {
		expect(
			headerMenuItems("Count", null).map((item) => [item.title, item.checked ?? false]),
		).toEqual([
			["Copy text", false],
			["Sort ascending", false],
			["Sort descending", false],
		]);
		expect(
			headerMenuItems("Count", { descending: true }).map((item) => [
				item.title,
				item.checked ?? false,
			]),
		).toEqual([
			["Copy text", false],
			["Sort ascending", false],
			["Sort descending", true],
			["Clear sort", false],
		]);
		expect(headerMenuItems("Count", null)[0].action).toEqual({ kind: "copy", text: "Count" });
	});

	it("offers a duration or size column's units in a Change unit submenu, the reader's pick checked", () => {
		const titles = (items: readonly CellMenuItem[], indent = ""): string[] =>
			items.flatMap((item) => [
				`${indent}${item.checked ? "✓ " : ""}${item.title}${item.subtitle ? `: ${item.subtitle}` : ""}`,
				...titles(item.children ?? [], `${indent}> `),
			]);
		expect(
			titles(headerMenuItems("Time", null, { type: "time", picked: null, automatic: "s" })),
		).toEqual([
			"Copy text: Time",
			"Sort ascending",
			"Sort descending",
			"Change unit: Automatic: seconds",
			"> ✓ Automatic: Now seconds",
			"> Show in milliseconds",
			"> Show in seconds",
			"> Show in minutes",
			"> Show in hours",
			"> Show in days",
		]);
		const size = headerMenuItems(
			"Size",
			{ descending: false },
			{ type: "bytes", picked: "MB", automatic: "KB" },
		);
		expect(titles(size).slice(3)).toEqual([
			"Clear sort",
			"Change unit: MB",
			"> Automatic: Now KB",
			"> Show in bytes",
			"> Show in KB",
			"> ✓ Show in MB",
			"> Show in GB",
			"> Show in TB",
			"> Show in PB",
		]);
		const change = size.find((item) => item.title === "Change unit")!;
		expect(change.action).toEqual({ kind: "submenu" });
		expect(change.children?.[0]).toMatchObject({
			label: "Automatic unit, now KB",
			action: { kind: "unit", unit: null },
		});
		expect(change.children?.[1].action).toEqual({ kind: "unit", unit: "B" });
		expect(
			headerMenuItems("Size", null, { type: "bytes", picked: "B", automatic: "KB" }).at(-1)
				?.subtitle,
		).toBe("Bytes");
	});

	it("has no Copy for a header that shows no text, and still sorts", () => {
		expect(headerMenuItems("", null).map((item) => item.title)).toEqual([
			"Sort ascending",
			"Sort descending",
		]);
	});
});
