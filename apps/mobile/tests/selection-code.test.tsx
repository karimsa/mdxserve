import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Alert, Dimensions, processColor, StyleSheet } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { Uniwind } from "uniwind";
import "../src/global.css";
import {
	captureAnchor,
	mapNormalizedRange,
	resolveAnchor,
	type AnchorFields,
} from "@mdxserve/client/comments/anchor";
import { highlightsOf } from "@mdxserve/client/comments/highlights";
import { codeRuns, type CodeRun } from "@mdxserve/client/document/code-runs";
import { encodeStyle } from "@mdxserve/shared/code-tokens";
import { collectTreeBlocks } from "@mdxserve/client/comments/tree-blocks";
import type { CodeNode, DocumentTree, TreeNode } from "@mdxserve/client/document/tree-types";
import {
	CommentHighlightsContext,
	type CommentHighlights,
} from "@mdxserve/ui/document/comment-highlights";
import { DocumentEnvironmentProvider } from "@mdxserve/ui/document/environment";
import { NodeList } from "@mdxserve/ui/document/nodes";
import { SelectableBlockContext } from "@mdxserve/ui/document/text-runs";
import type { NativeTextRun } from "../modules/selectable-text";
import { DiagramBlock } from "../src/diagram/DiagramBlock";
import { DiagramSizes, DiagramSizesContext } from "../src/diagram/sizes";
import { DiagramViews, DiagramViewsContext } from "../src/diagram/diagram-views";
import { appDocumentEnvironment } from "../src/document-environment";
import { CodeFrame, CodeText } from "../src/document/CodeFrame";
import { DocumentSelectionContext, selectableBlock } from "../src/selection/SelectableBlock";
import { CODE_SELECTABLE_UNITS, selectableCode } from "../src/selection/SelectableCode";
import { loadCompiledStylesheet, resolveTheme } from "./stylesheet/analyze.js";

// The development build's native view, as a host element the test reads the props of.
jest.mock("../modules/selectable-text", () => {
	const { createElement } = jest.requireActual<typeof import("react")>("react");
	return {
		SelectableTextView: (props: object) => createElement("SelectableTextView", props),
	};
});

const sheet = loadCompiledStylesheet();

const SOURCE = "function add(a, b) {\n\treturn a + b;  \n}\n\n// done";
const LINES = 5;
const FONT_SCALE = 1.25;

function code(value: string, lang = "ts"): CodeNode {
	return {
		type: "code",
		id: null,
		lang,
		title: null,
		showLineNumbers: false,
		highlightLines: [],
		value,
	} as CodeNode;
}

function document(node: CodeNode = code(SOURCE)): DocumentTree {
	return {
		schemaVersion: 1,
		metadata: { openGraph: [] },
		toc: [],
		children: [
			{
				type: "section",
				id: "guide",
				level: 2,
				heading: [{ type: "text", value: "Guide" }],
				children: [node],
			},
		],
	} as unknown as DocumentTree;
}

interface Host {
	type: string;
	props: Record<string, any>;
	children: (Host | string)[] | null;
}

function hosts(tree: unknown): Host[] {
	if (!tree || typeof tree !== "object") return [];
	if (Array.isArray(tree)) return tree.flatMap(hosts);
	const host = tree as Host;
	return [host, ...hosts(host.children ?? [])];
}

/** The code blocks' native views (the heading above them is one too, with wrapping). */
function views(): Host[] {
	return hosts(screen.toJSON()).filter(
		(host) => host.type === "SelectableTextView" && host.props.wraps === false,
	);
}

/** The rendered tree as it would be drawn: its hosts and props, without handler identities. */
function drawn(): string {
	return JSON.stringify(screen.toJSON());
}

function only(): Host {
	const found = views();
	expect(found).toHaveLength(1);
	return found[0];
}

function joined(view: Host): string {
	return (view.props.runs as NativeTextRun[]).map((run) => run.text).join("");
}

function highlightsFor(tree: DocumentTree, quotes: Record<string, string>, active: string | null) {
	const blocks = collectTreeBlocks(tree);
	const resolutions = new Map(
		Object.entries(quotes).map(([id, quote]) => {
			const block = blocks.blocks.findIndex((candidate) => candidate.text.includes(quote));
			const start = blocks.blocks[block].text.indexOf(quote);
			const range = mapNormalizedRange(blocks.blocks[block].nodes, start, start + quote.length)!;
			const anchor = captureAnchor(blocks.descriptions, { blockIndex: block, ...range })!;
			return [id, resolveAnchor(anchor, blocks.index)];
		}),
	);
	const highlights = highlightsOf(blocks, resolutions);
	const pressHighlight = jest.fn();
	const store: CommentHighlights = {
		subscribe: () => () => {},
		highlightsOf: (source) => highlights.get(source),
		cellThreads: () => undefined,
		activeThread: () => active,
		pressHighlight,
	};
	return { store, pressHighlight };
}

function providers(
	tree: DocumentTree,
	{
		selectable = selectableBlock,
		startThread = jest.fn<(anchor: AnchorFields) => void>(),
		highlights = null,
	}: {
		selectable?: typeof selectableBlock;
		startThread?: ((anchor: AnchorFields) => void) | null;
		highlights?: CommentHighlights | null;
	},
	children: ReactElement,
) {
	return (
		<SafeAreaProvider
			initialMetrics={{
				frame: { x: 0, y: 0, width: 466, height: 900 },
				insets: { top: 0, left: 0, right: 0, bottom: 0 },
			}}
		>
			<DiagramViewsContext value={new DiagramViews()}>
				<DiagramSizesContext value={new DiagramSizes()}>
					<DocumentEnvironmentProvider value={appDocumentEnvironment}>
						<CommentHighlightsContext value={highlights}>
							<DocumentSelectionContext value={{ blocks: collectTreeBlocks(tree), startThread }}>
								<SelectableBlockContext value={selectable}>{children}</SelectableBlockContext>
							</DocumentSelectionContext>
						</CommentHighlightsContext>
					</DocumentEnvironmentProvider>
				</DiagramSizesContext>
			</DiagramViewsContext>
		</SafeAreaProvider>
	);
}

async function draw(tree: DocumentTree, options: Parameters<typeof providers>[1] = {}) {
	const startThread = options.startThread === undefined ? jest.fn() : options.startThread;
	await render(
		providers(tree, { ...options, startThread }, <NodeList nodes={tree.children as TreeNode[]} />),
	);
	return { startThread };
}

beforeEach(async () => {
	const size = { width: 466, height: 900, scale: 3, fontScale: FONT_SCALE };
	await act(async () => Dimensions.set({ window: size, screen: size }));
});

describe.each(["light", "dark"] as const)("a selectable code block (%s)", (theme) => {
	const { variables } = resolveTheme(sheet, theme);
	const color = (name: string) => processColor(variables[name] as string);

	it("is one native view of the source, unwrapped, in the code colour and at the computed height", async () => {
		Uniwind.setTheme(theme);
		await draw(document());
		const view = only();
		expect(joined(view)).toBe(SOURCE);
		expect(view.props).toMatchObject({
			wraps: false,
			copiesPlainText: true,
			heading: false,
			lineHeight: 20,
			fontScale: FONT_SCALE,
			commentTitle: "Comment",
		});
		expect(view.props.runs[0]).toMatchObject({
			fontFamily: "JetBrains Mono",
			color: color("--code-fg"),
			backgroundColor: null,
		});
		expect(StyleSheet.flatten(view.props.style).height).toBeCloseTo(LINES * 20 * FONT_SCALE);
		// The Text drawing (Expo Go) uses the same face, size, line height and colour.
		await draw(document(), { selectable: null });
		const fallback = screen.getByText(SOURCE);
		expect(StyleSheet.flatten(fallback.props.style)).toMatchObject({
			fontFamily: view.props.runs[0].fontFamily,
			fontSize: view.props.runs[0].fontSize,
			lineHeight: 20,
			color: variables["--code-fg"],
		});
	});

	it("draws tokens in the theme's syntax colours, bold in the code's medium weight", async () => {
		Uniwind.setTheme(theme);
		const node = code("let x = 1");
		const Selectable = selectableCode!;
		const tokens: CodeRun[] = [
			{ text: "let", color: "keyword", bold: true as const },
			{ text: " x = ", color: "plain" },
			{ text: "1", color: "number", underline: true as const },
		];
		await render(
			providers(
				document(node),
				{},
				<Selectable node={node} value={node.value} tokens={tokens} fallback={null} />,
			),
		);
		const runs = only().props.runs as NativeTextRun[];
		expect(runs.map((run) => run.text)).toEqual(["let", " x = ", "1"]);
		expect(runs[0]).toMatchObject({ color: color("--syntax-keyword"), fontWeight: 500 });
		expect(runs[1]).toMatchObject({ color: color("--code-fg"), fontWeight: 400 });
		expect(runs[2]).toMatchObject({ color: color("--syntax-number"), underline: true });
	});

	it("draws highlighted code in the same colours, weights and styles as the Text drawing", async () => {
		Uniwind.setTheme(theme);
		const node = {
			...code('const a = "s"; // note\nreturn a;'),
			tokens: [
				[
					5,
					encodeStyle("keyword", 1),
					5,
					encodeStyle("plain", 0),
					3,
					encodeStyle("string", 2),
					2,
					encodeStyle("punct", 0),
					7,
					encodeStyle("comment", 4),
				],
				[
					6,
					encodeStyle("keyword", 0),
					1,
					encodeStyle("plain", 0),
					1,
					encodeStyle("function", 0),
					1,
					encodeStyle("punct", 0),
				],
			],
		} as CodeNode;
		expect(codeRuns(node)).not.toBeNull();
		const tree = document(node);
		// The Text drawing (Expo Go): each coloured run is a nested Text.
		await render(providers(tree, { selectable: null }, <CodeFrame node={node} />));
		const shown = new Map<string, Record<string, unknown>>();
		for (const host of hosts(screen.toJSON()))
			if (
				host.type === "Text" &&
				host.children?.length === 1 &&
				typeof host.children[0] === "string"
			)
				shown.set(host.children[0], StyleSheet.flatten(host.props.style) ?? {});
		// The block's own Text, whose colour a plain run takes.
		const outer = hosts(screen.toJSON()).find(
			(host) => host.type === "Text" && host.props.selectable,
		);
		const block = StyleSheet.flatten(outer?.props.style) ?? {};
		await render(providers(tree, {}, <CodeFrame node={node} />));
		const runs = only().props.runs as NativeTextRun[];
		expect(runs.map((run) => run.text).join("")).toBe(node.value);
		expect(new Set(runs.map((run) => run.color)).size).toBeGreaterThanOrEqual(5);
		for (const run of runs) {
			const style = shown.get(run.text) ?? {};
			expect([run.text, run.color]).toEqual([
				run.text,
				processColor((style.color ?? block.color) as string),
			]);
			expect([run.text, run.fontWeight]).toEqual([
				run.text,
				Number(style.fontWeight ?? block.fontWeight ?? 400),
			]);
			expect([run.text, run.italic]).toEqual([run.text, style.fontStyle === "italic"]);
			expect([run.text, run.underline]).toEqual([
				run.text,
				String(style.textDecorationLine ?? "").includes("underline"),
			]);
		}
	});

	it("draws a thread's quote in the highlight colour and the active one in the active colour; a tap opens it", async () => {
		Uniwind.setTheme(theme);
		const tree = document();
		const { store, pressHighlight } = highlightsFor(tree, { one: "add(a, b)", two: "done" }, "two");
		await draw(tree, { highlights: store });
		const runs = only().props.runs as NativeTextRun[];
		const highlighted = runs.findIndex((run) => run.text === "add(a, b)");
		expect(runs[highlighted].backgroundColor).toBe(color("--comment-highlight"));
		expect(runs[highlighted].pressable).toBe(true);
		expect(runs.find((run) => run.text === "done")?.backgroundColor).toBe(
			color("--comment-highlight-active"),
		);
		expect(only().props.actions).toEqual([
			{ name: "Show comment on: add(a, b)", index: highlighted },
			{ name: "Show comment on: done", index: runs.length - 1 },
		]);
		await act(async () => only().props.onPressRun({ nativeEvent: { index: highlighted } }));
		expect(pressHighlight).toHaveBeenCalledWith(["one"]);
	});
});

describe("a selectable code block's events", () => {
	it("starts a thread on lines 2 to 3, quoted with its whitespace collapsed", async () => {
		const { startThread } = await draw(document());
		const start = SOURCE.indexOf("return");
		const end = SOURCE.indexOf("}") + 1;
		await act(async () =>
			only().props.onComment({ nativeEvent: { start, end, text: SOURCE.slice(start, end) } }),
		);
		expect(startThread).toHaveBeenCalledWith({
			heading: "Guide",
			block: "function add(a, b) { return a + b; } // done",
			quote: "return a + b; }",
		});
	});

	it("says so when the selection is only whitespace", async () => {
		const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
		const { startThread } = await draw(document());
		const start = SOURCE.indexOf("\n\n");
		await act(async () =>
			only().props.onComment({ nativeEvent: { start, end: start + 2, text: "\n\n" } }),
		);
		expect(startThread).not.toHaveBeenCalled();
		expect(alert).toHaveBeenCalledWith("This selection could not be turned into a comment.");
		alert.mockRestore();
	});

	it("offers no Comment where the reader may not write", async () => {
		await draw(document(), { startThread: null });
		expect(only().props.commentTitle).toBeUndefined();
	});

	it("offers Copy only in a Mermaid block's Code view, which is not one of the web's blocks", async () => {
		const node = code("flowchart LR\n  A --> B", "mermaid");
		const tree = document(node);
		await render(providers(tree, {}, <DiagramBlock node={node} />));
		expect(views()).toHaveLength(0);
		await fireEvent.press(screen.getByRole("tab", { name: "Code" }));
		expect(joined(only())).toBe(node.value);
		expect(only().props.commentTitle).toBeUndefined();
	});

	it("widens to the longest line the native view reports, and a reused view ignores another block's size", async () => {
		const tree = document();
		const { rerender } = await render(
			providers(tree, {}, <CodeFrame node={(tree.children[0] as any).children[0]} />),
		);
		await fireEvent(screen.getByTestId("selectable-code").parent!.parent!, "layout", {
			nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 0 } },
		});
		expect(StyleSheet.flatten(only().props.style).width).toBe(400 - 32);
		await act(async () =>
			only().props.onTextSize({ nativeEvent: { width: 912, height: LINES * 20 * FONT_SCALE } }),
		);
		expect(StyleSheet.flatten(only().props.style).width).toBe(912);
		// The list recycles the row for another block: its size is not this one's.
		const other = code("x");
		await rerender(providers(document(other), {}, <CodeFrame node={other} />));
		expect(StyleSheet.flatten(only().props.style)).toMatchObject({
			width: 400 - 32,
			height: 20 * FONT_SCALE,
		});
	});

	it.each([
		["ios", LINES * 20 * FONT_SCALE],
		["android", LINES * 18],
	] as const)(
		"on %s, is %s tall once the native view reports a height below the computed one",
		async (os, expected) => {
			const { Platform } = require("react-native") as typeof import("react-native");
			const before = Platform.OS;
			Platform.OS = os;
			try {
				const tree = document();
				await render(
					providers(tree, {}, <CodeFrame node={(tree.children[0] as any).children[0]} />),
				);
				// Android scales a raised text size non-linearly: its native lines are shorter.
				await act(async () =>
					only().props.onTextSize({ nativeEvent: { width: 300, height: LINES * 18 } }),
				);
				expect(StyleSheet.flatten(only().props.style).height).toBeCloseTo(expected);
			} finally {
				Platform.OS = before;
			}
		},
	);

	it("draws the block with Text when the native view cannot read its runs", async () => {
		await draw(document());
		await act(async () => only().props.onRunsError({ nativeEvent: { message: "bad" } }));
		expect(views()).toHaveLength(0);
		expect(screen.getByText(SOURCE)).toBeOnTheScreen();
	});
});

describe("a code block drawn as today", () => {
	/** The element tree `main` draws: the frame around `CodeText`. */
	async function today(node: CodeNode) {
		const tree = document(node);
		await render(
			providers(
				tree,
				{ selectable: null },
				<CodeFrame node={node}>
					<CodeText value={node.value} source={node} />
				</CodeFrame>,
			),
		);
		return drawn();
	}

	it("is today's Text where the module is absent (Expo Go, or inside a linked card)", async () => {
		const node = code(SOURCE);
		const expected = await today(node);
		await render(providers(document(node), { selectable: null }, <CodeFrame node={node} />));
		expect(drawn()).toBe(expected);
		expect(views()).toHaveLength(0);
	});

	it("is today's Text above the length cap, even with the module", async () => {
		const node = code("x".repeat(CODE_SELECTABLE_UNITS + 1));
		const expected = await today(node);
		await render(providers(document(node), {}, <CodeFrame node={node} />));
		expect(drawn()).toBe(expected);
	});
});
