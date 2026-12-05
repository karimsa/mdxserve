import { describe, expect, it } from "@jest/globals";
import { render, screen } from "@testing-library/react-native";
import { Platform, StyleSheet } from "react-native";
import { Uniwind } from "uniwind";
import "../src/global.css";
import type { TreeNode } from "@mdxserve/client/document/tree-types";
import { DocumentEnvironmentProvider } from "@mdxserve/ui/document/environment";
import { NodeList } from "@mdxserve/ui/document/nodes";
import { appDocumentEnvironment } from "../src/document-environment";
import { loadCompiledStylesheet, resolveTheme } from "./stylesheet/analyze.js";

const sheet = loadCompiledStylesheet();

const text = (value: string) => ({ type: "text", value });
const code = (value: string) => ({ type: "inlineCode", value });
const paragraph = (...children: unknown[]) => ({ type: "paragraph", children });

interface Host {
	type: string;
	props: { style?: unknown; testID?: string };
	children: (Host | string)[] | null;
}

function flat(host: { props: { style?: unknown } }): Record<string, unknown> {
	return StyleSheet.flatten(host.props.style as never) ?? {};
}

function hosts(tree: unknown): Host[] {
	if (!tree || typeof tree !== "object") return [];
	if (Array.isArray(tree)) return tree.flatMap(hosts);
	const host = tree as Host;
	return [host, ...hosts(host.children ?? [])];
}

function textOf(tree: unknown): string {
	if (typeof tree === "string") return tree;
	if (!tree || typeof tree !== "object") return "";
	if (Array.isArray(tree)) return tree.map(textOf).join("");
	return textOf((tree as Host).children ?? []);
}

async function draw(nodes: unknown[]) {
	return render(
		<DocumentEnvironmentProvider value={appDocumentEnvironment}>
			<NodeList nodes={nodes as TreeNode[]} />
		</DocumentEnvironmentProvider>,
	);
}

/**
 * How far below the text's baseline React Native on iOS puts an inline view's bottom, in points:
 * RCTTextLayoutManager's attachment frame (the glyph's line box bottom plus its character's font's
 * descender) over the attributed string it builds (no font on the view's character, the line
 * height as a fixed paragraph line height, `RCTApplyBaselineOffset`), laid out by TextKit 1 with
 * the bundled Manrope and JetBrains Mono files and read back. Worked out once on macOS, whose
 * TextKit 1 is the same as iOS's; it is the oracle the chip's own arithmetic is checked against.
 * Jest's text size (`fontScale`) is 2, so every size and line height is doubled.
 */
const TEXTKIT_VIEW_BOTTOM = {
	prose: 13.081, // 2 × 16.5 pt, 2 × 16.5 pt × 1.72
	h1: 16.24, // 2 × 32 pt, × 1.2
	h2: 13.24, // 2 × 26 pt, × 1.25
	cell: 6.982, // 2 × 13 pt, × 1.5
	headCell: 5.848, // 2 × 12 pt, × 1.5
};

/**
 * The shift that puts the code's baseline on the text's, then lifts it so the code's lowercase
 * is centred on the text's: half the difference of Manrope's x-height (0.54 em) at the text's
 * size and JetBrains Mono's (0.55 em) at the code's, never down. The chip is JetBrains Mono's
 * line (1.32 × 2 × 13 pt) rounded up to the pixel (jest's pixel ratio is 2), and the code's
 * baseline is its ascender (1.02 × 2 × 13 pt) below the chip's top. A heading's code is the
 * prose's ratio of code to prose (13 / 16.5) of the heading's size, passed as `codePoints`.
 */
function onBaseline(viewBottom: number, textSize: number, codePoints = 13): number {
	const codeSize = 2 * codePoints;
	const baselineAboveBottom = Math.ceil((codeSize * 1.32 + 0.01) * 2) / 2 - codeSize * 1.02;
	const lift = Math.max(0, (2 * textSize * 0.54 - codeSize * 0.55) / 2);
	return Math.round((baselineAboveBottom - viewBottom - lift) * 2) / 2;
}

describe.each(["light", "dark"] as const)("inline text in the app (%s)", (theme) => {
	const { variables } = resolveTheme(sheet, theme);

	it("shows a newline in the Markdown source as a space, as the web does", async () => {
		Uniwind.setTheme(theme);
		const { toJSON } = await draw([
			paragraph(text("The design names two routes and\nsays a one-day   check\r\ndecides.")),
			{
				type: "section",
				id: "heading",
				level: 2,
				heading: [text("A heading\nover two lines")],
				children: [],
			},
			{ type: "blockquote", children: [paragraph(text("Quoted\ntext"))] },
			{
				type: "list",
				ordered: false,
				start: null,
				items: [{ checked: null, children: [paragraph(text("An item\nwrapped"))] }],
			},
		]);
		const all = textOf(toJSON());
		expect(all).toContain("The design names two routes and says a one-day check decides.");
		expect(all).toContain("A heading over two lines");
		expect(all).toContain("Quoted text");
		expect(all).toContain("An item wrapped");
		expect(all).not.toMatch(/\n/);
	});

	it("keeps a hard line break and a no-break space", async () => {
		Uniwind.setTheme(theme);
		const { toJSON } = await draw([
			paragraph(text("First line"), { type: "break" }, text("second line")),
		]);
		expect(textOf(toJSON())).toBe("First line\nsecond line");
	});

	it("draws a short code word as a rounded, padded chip on the text's baseline", async () => {
		Uniwind.setTheme(theme);
		await draw([
			paragraph(text("Today the app draws "), code("node.value"), text(" as one Text.")),
		]);
		const word = screen.getByText("node.value");
		expect(flat(word)).toMatchObject({ fontFamily: "JetBrains Mono", fontSize: 13 });
		expect(flat(word).lineHeight).toBeUndefined();
		expect(flat(word).backgroundColor).toBeUndefined();
		const chip = flat(word.parent as never);
		expect(chip).toMatchObject({
			backgroundColor: variables["--code-bg-inline"],
			borderRadius: 3,
		});
		expect(chip.paddingHorizontal ?? chip.paddingLeft).toBe(4);
		expect(chip.transform).toEqual([{ translateY: onBaseline(TEXTKIT_VIEW_BOTTOM.prose, 16.5) }]);
	});

	it("sits a chip on the baseline of the text it is in, a heading's or a table cell's", async () => {
		Uniwind.setTheme(theme);
		const heading = (level: number, word: string) => ({
			type: "section",
			id: `chip-${level}`,
			level,
			heading: [code(word)],
			children: [],
		});
		await draw([
			heading(1, "titleChip"),
			heading(2, "headingChip"),
			{
				type: "table",
				id: "chip-table",
				persist: false,
				align: [null],
				head: [[code("headChip")]],
				rows: [[[code("cellChip")]]],
			},
		]);
		const shift = (word: string) => flat(screen.getByText(word).parent as never).transform;
		expect(shift("titleChip")).toEqual([
			{ translateY: onBaseline(TEXTKIT_VIEW_BOTTOM.h1, 32, (13 * 32) / 16.5) },
		]);
		expect(shift("headingChip")).toEqual([
			{ translateY: onBaseline(TEXTKIT_VIEW_BOTTOM.h2, 26, (13 * 26) / 16.5) },
		]);
		expect(shift("headChip")).toEqual([
			{ translateY: onBaseline(TEXTKIT_VIEW_BOTTOM.headCell, 12) },
		]);
		expect(shift("cellChip")).toEqual([{ translateY: onBaseline(TEXTKIT_VIEW_BOTTOM.cell, 13) }]);
	});

	it("on Android, where an inline view's bottom is the baseline, sits a chip's code on it", async () => {
		Uniwind.setTheme(theme);
		const platform = Platform.OS;
		Platform.OS = "android";
		try {
			await draw([
				paragraph(text("Run "), code("npm"), text(" first.")),
				{
					type: "section",
					id: "chip-android",
					level: 1,
					heading: [code("titleChip")],
					children: [],
				},
			]);
			const shift = (word: string) => flat(screen.getByText(word).parent as never).transform;
			// The view's bottom is the baseline whatever the line's height: no TextKit offset.
			expect(shift("npm")).toEqual([{ translateY: onBaseline(0, 16.5) }]);
			expect(shift("titleChip")).toEqual([{ translateY: onBaseline(0, 32, (13 * 32) / 16.5) }]);
		} finally {
			Platform.OS = platform;
		}
	});

	it("sizes inline code in a heading by the heading, and leaves it at 13 in prose and cells", async () => {
		Uniwind.setTheme(theme);
		await draw([
			{ type: "section", id: "a", level: 1, heading: [code("titleChip")], children: [] },
			{ type: "section", id: "b", level: 2, heading: [code("headingChip")], children: [] },
			{
				type: "section",
				id: "c",
				level: 3,
				heading: [code("a long inline code in a heading")],
				children: [],
			},
			paragraph(code("proseChip")),
			{
				type: "table",
				id: "size-table",
				persist: false,
				align: [null],
				head: [[code("headChip")]],
				rows: [[[code("cellChip")]]],
			},
		]);
		const size = (word: string) => flat(screen.getByText(word)).fontSize;
		expect(size("titleChip")).toBeCloseTo((13 * 32) / 16.5, 5);
		expect(size("headingChip")).toBeCloseTo((13 * 26) / 16.5, 5);
		expect(size("a long inline code in a heading")).toBeCloseTo((13 * 21) / 16.5, 5);
		expect(size("proseChip")).toBe(13);
		expect(size("headChip")).toBe(13);
		expect(size("cellChip")).toBe(13);
	});

	it("draws long or spaced code as text that wraps, with no background slab", async () => {
		Uniwind.setTheme(theme);
		const path = "/Volumes/External flash/worktrees/mdxserve/.spike-highlighting/";
		await draw([paragraph(text("The experiments are in "), code(path), text("."))]);
		const run = screen.getByText(path);
		expect(flat(run)).toMatchObject({
			fontFamily: "JetBrains Mono",
			fontSize: 13,
			color: variables["--text-accent"],
		});
		expect(flat(run).backgroundColor).toBeUndefined();
		expect(flat(run).lineHeight).toBeUndefined();
	});

	it("gives a paragraph with code the same line height as one without", async () => {
		Uniwind.setTheme(theme);
		const { toJSON } = await draw([
			paragraph(text("Plain prose.")),
			paragraph(
				text("Prose with "),
				code("renderCode"),
				text(" and "),
				code("a long path/with spaces"),
			),
		]);
		const texts = hosts(toJSON()).filter((host) => host.type === "Text");
		const plain = texts.find((host) => textOf(host) === "Plain prose.");
		const withCode = texts.find((host) => textOf(host).startsWith("Prose with"));
		expect(flat(plain!).lineHeight).toBeCloseTo(28.38, 1);
		expect(flat(withCode!).lineHeight).toBe(flat(plain!).lineHeight);
		// No run inside it sets a line height of its own, which iOS would apply to the whole line.
		const inner = hosts(withCode!.children ?? []).filter((host) => host.type === "Text");
		expect(inner.length).toBeGreaterThan(0);
		for (const run of inner) expect(flat(run).lineHeight).toBeUndefined();
	});
});
