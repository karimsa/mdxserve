import { describe, expect, it, jest } from "@jest/globals";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { Uniwind } from "uniwind";
import "../src/global.css";
import { encodeStyle } from "@mdxserve/shared/code-tokens";
import type { CodeNode, TreeNode } from "@mdxserve/client/document/tree-types";
import {
	CommentHighlightsContext,
	type CommentHighlights,
} from "@mdxserve/ui/document/comment-highlights";
import { DocumentEnvironmentProvider } from "@mdxserve/ui/document/environment";
import { NodeList } from "@mdxserve/ui/document/nodes";
import { appDocumentEnvironment } from "../src/document-environment";
import { loadCompiledStylesheet, resolveTheme } from "./stylesheet/analyze.js";

// Code blocks the server highlighted (getDocument with highlight: true), drawn with the real
// compiled stylesheet in both themes.

const sheet = loadCompiledStylesheet();

const KEYWORD = encodeStyle("keyword", 0);
const PLAIN = encodeStyle("plain", 0);
const STRING = encodeStyle("string", 0);
const COMMENT = encodeStyle("comment", 0);

/** `const name = "mdx"; // hi` then `return name`, as the server's tokens give it. */
function highlighted(): CodeNode {
	return {
		type: "code",
		id: null,
		lang: "ts",
		title: null,
		showLineNumbers: false,
		highlightLines: [],
		value: 'const name = "mdx"; // hi\nreturn name',
		tokens: [
			[5, KEYWORD, 6, PLAIN, 2, KEYWORD, 5, STRING, 2, encodeStyle("punct", 0), 5, COMMENT],
			[7, KEYWORD, 4, PLAIN],
		],
	};
}

interface Host {
	type: string;
	props: { style?: unknown; onPress?: unknown };
	children: (Host | string)[] | null;
}

function flat(host: { props: { style?: unknown } }): Record<string, unknown> {
	return StyleSheet.flatten(host.props.style as never) ?? {};
}

function shownText(tree: unknown): string {
	if (typeof tree === "string") return tree;
	if (!tree || typeof tree !== "object") return "";
	if (Array.isArray(tree)) return tree.map(shownText).join("");
	return shownText((tree as Host).children ?? []);
}

function hosts(tree: unknown): Host[] {
	if (!tree || typeof tree !== "object") return [];
	if (Array.isArray(tree)) return tree.flatMap(hosts);
	const host = tree as Host;
	return [host, ...hosts(host.children ?? [])];
}

/** The `Text` that holds the whole block: the one whose own children are the code's runs. */
function blockText(tree: unknown, value: string): Host {
	const found = hosts(tree).find(
		(host) => host.type === "Text" && shownText(host) === value && flat(host).padding !== undefined,
	);
	if (!found) throw new Error("no block text");
	return found;
}

async function draw(node: CodeNode, highlights: CommentHighlights | null = null) {
	return render(
		<DocumentEnvironmentProvider value={appDocumentEnvironment}>
			<CommentHighlightsContext value={highlights}>
				<NodeList nodes={[node] as TreeNode[]} />
			</CommentHighlightsContext>
		</DocumentEnvironmentProvider>,
	);
}

describe.each(["light", "dark"] as const)("a highlighted code block (%s)", (theme) => {
	const { variables } = resolveTheme(sheet, theme);

	it("colours each run from the theme's syntax tokens and keeps the text as it is", async () => {
		Uniwind.setTheme(theme);
		const node = highlighted();
		const { toJSON } = await draw(node);
		const block = blockText(toJSON(), node.value);
		expect(flat(block).color).toBe(variables["--code-fg"]);
		expect(flat(screen.getByText("const")).color).toBe(variables["--syntax-keyword"]);
		expect(flat(screen.getByText('"mdx"')).color).toBe(variables["--syntax-string"]);
		expect(flat(screen.getByText("// hi")).color).toBe(variables["--syntax-comment"]);
		// Plain runs and the line break are bare strings in the block's own Text.
		expect(block.children).toContain(" name ");
		expect(variables["--syntax-keyword"]).toMatch(/^#/);
	});

	it("draws a block with no tokens, or tokens that do not fit, as one plain string", async () => {
		Uniwind.setTheme(theme);
		const { tokens: _tokens, ...plain } = highlighted();
		const { toJSON } = await draw(plain);
		expect(blockText(toJSON(), plain.value).children).toEqual([plain.value]);
		await screen.unmount();
		const broken = { ...highlighted(), tokens: [[5, KEYWORD]] };
		const second = await draw(broken);
		expect(blockText(second.toJSON(), broken.value).children).toEqual([broken.value]);
	});

	it("keeps a comment highlight across runs, with the runs' colours and the highlight's press", async () => {
		Uniwind.setTheme(theme);
		const node = highlighted();
		const pressHighlight = jest.fn();
		// The same array until it changes, as the document screen's store gives it.
		const nodeHighlights = [{ start: 2, end: 13, threadId: "t1" }];
		const highlights: CommentHighlights = {
			subscribe: () => () => {},
			highlightsOf: (source) => (source === node ? nodeHighlights : undefined),
			cellThreads: () => undefined,
			activeThread: () => null,
			pressHighlight,
		};
		const { toJSON } = await draw(node, highlights);
		expect(shownText(blockText(toJSON(), node.value))).toBe(node.value);
		const keyword = screen.getByText("nst");
		expect(flat(keyword).color).toBe(variables["--syntax-keyword"]);
		expect(flat(keyword).backgroundColor).toBe(variables["--comment-highlight"]);
		const plain = screen.getByText(" name ");
		expect(flat(plain).backgroundColor).toBe(variables["--comment-highlight"]);
		expect(flat(screen.getByText("co")).backgroundColor).toBeUndefined();
		await fireEvent.press(plain);
		expect(pressHighlight).toHaveBeenCalledWith(["t1"]);
	});
});

describe("switching theme", () => {
	it("recolours the same tokens", async () => {
		const node = highlighted();
		Uniwind.setTheme("light");
		await draw(node);
		const light = flat(screen.getByText("const")).color;
		await screen.unmount();
		Uniwind.setTheme("dark");
		await draw(node);
		const dark = flat(screen.getByText("const")).color;
		expect(light).toBe(resolveTheme(sheet, "light").variables["--syntax-keyword"]);
		expect(dark).toBe(resolveTheme(sheet, "dark").variables["--syntax-keyword"]);
		expect(light).not.toBe(dark);
	});
});
