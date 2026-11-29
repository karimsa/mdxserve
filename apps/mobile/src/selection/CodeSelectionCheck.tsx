import { useCallback, useMemo, useState } from "react";
import { View } from "react-native";
import type { AnchorFields } from "@mdxserve/client/comments/anchor";
import { collectTreeBlocks } from "@mdxserve/client/comments/tree-blocks";
import { codeRuns, type CodeRun } from "@mdxserve/client/document/code-runs";
import type { CodeNode, DocumentTree } from "@mdxserve/client/document/tree-types";
import { encodeStyle, FONT_BOLD, FONT_ITALIC, FONT_UNDERLINE } from "@mdxserve/shared/code-tokens";
import { SelectableBlockContext } from "@mdxserve/ui/document/text-runs";
import { Pressable } from "@mdxserve/ui/primitives/Pressable";
import { Text } from "@mdxserve/ui/primitives/Text";
import { readText } from "../clipboard";
import { CodeFrame, CodeText } from "../document/CodeFrame";
import {
	DocumentSelectionContext,
	selectableBlock,
	type DocumentSelection,
} from "./SelectableBlock";
import { selectableCode } from "./SelectableCode";

function codeNode(id: string, value: string, title = id): CodeNode {
	return {
		type: "code",
		id,
		lang: "ts",
		title,
		showLineNumbers: false,
		highlightLines: [],
		value,
	} as CodeNode;
}

/**
 * A code node highlighted with `runs`, its tokens in the server's form (per line, a length and
 * a style for each run), so the selectable and the `Text` drawing both colour it through
 * `codeRuns`, as a highlighted document's blocks are.
 */
function highlighted(id: string, title: string, runs: readonly CodeRun[]): CodeNode {
	const tokens: number[][] = [[]];
	for (const run of runs) {
		const style = encodeStyle(
			run.color,
			(run.italic ? FONT_ITALIC : 0) |
				(run.bold ? FONT_BOLD : 0) |
				(run.underline ? FONT_UNDERLINE : 0),
		);
		run.text.split("\n").forEach((part, index) => {
			if (index > 0) tokens.push([]);
			if (part !== "") tokens[tokens.length - 1].push(part.length, style);
		});
	}
	return { ...codeNode(id, runs.map((run) => run.text).join(""), title), tokens } as CodeNode;
}

/**
 * The short sample, 8 lines: a tab-indented line ending in three spaces, two blank lines, an
 * emoji, a CJK word and a line of 200 characters, in tokens of three colours, one bold, one
 * italic, one underlined.
 */
const SHORT_TOKENS: CodeRun[] = [
	{ text: "function", color: "keyword", bold: true },
	{ text: " greet(name) {\n\t", color: "plain" },
	{ text: "return", color: "keyword" },
	{ text: " ", color: "plain" },
	{ text: '"Hello, 👋🏽 " + name;', color: "string", italic: true },
	{ text: "   \n}\n\n\n", color: "plain" },
	{ text: "// 漢字 comment", color: "comment", underline: true },
	{ text: `\nconst wide = "${"w".repeat(184)}";`, color: "plain" },
	{ text: "\nexport { greet, wide };", color: "plain" },
];
const SHORT = highlighted("short", "short · line 2 ends in 3 spaces", SHORT_TOKENS);

/**
 * Near the highlighting caps: 1,000 lines, about 63 KB, and 4,999 runs (keyword, plain,
 * string, punctuation, and the line break in a plain run of its own).
 */
function longSample(): CodeNode {
	const runs: CodeRun[] = [];
	for (let line = 0; line < 1000; line++) {
		const name = `v${String(line).padStart(4, "0")}`;
		runs.push(
			{ text: "const", color: "keyword" },
			{ text: ` ${name} = `, color: "plain" },
			{ text: `"${"s".repeat(45)}"`, color: "string" },
			{ text: ";", color: "punct" },
		);
		if (line < 999) runs.push({ text: "\n", color: "plain" });
	}
	return highlighted("long", "long · 1,000 lines, 4,999 coloured runs", runs);
}

const PLAIN_LONG = codeNode(
	"long-plain",
	Array.from({ length: 3000 }, (_, line) => `line ${line + 1}: ${"x".repeat(line % 30)}`).join(
		"\n",
	),
);

function documentOf(nodes: CodeNode[]): DocumentTree {
	return {
		schemaVersion: 1,
		metadata: { openGraph: [] },
		toc: [],
		children: [
			{
				type: "section",
				id: "code-check",
				level: 2,
				heading: [{ type: "text", value: "Code check" }],
				children: nodes,
			},
		],
	} as unknown as DocumentTree;
}

function round(value: number): string {
	return value.toFixed(1);
}

interface Sizes {
	computed: number;
	native: number;
	width: number;
}

/** A block drawn selectable and, under it, with `Text`; both colour it from its tokens. */
function Sample({ node, onBox }: { node: CodeNode; onBox: (key: string, height: number) => void }) {
	const Selectable = selectableCode;
	if (!Selectable) return null;
	return (
		<View>
			<View onLayout={(event) => onBox(`${node.id}:selectable`, event.nativeEvent.layout.height)}>
				<CodeFrame node={node}>
					<Selectable
						node={node}
						value={node.value}
						tokens={codeRuns(node)}
						fallback={<CodeText value={node.value} source={node} />}
					/>
				</CodeFrame>
			</View>
			<Text size="sm" tone="muted">
				The same block drawn with Text:
			</Text>
			<View onLayout={(event) => onBox(`${node.id}:text`, event.nativeEvent.layout.height)}>
				<CodeFrame node={node}>
					<CodeText value={node.value} source={node} />
				</CodeFrame>
			</View>
		</View>
	);
}

/**
 * The code half of the selection check: a short sample with tokens, and, on request, the long
 * ones at the highlighting caps; each drawn selectable and with `Text`, with their heights, the
 * native width, the last Comment's quote and what Copy put on the clipboard.
 */
export function CodeSelectionCheck() {
	const [anchor, setAnchor] = useState<AnchorFields | null>(null);
	const [long, setLong] = useState(false);
	const [sizes, setSizes] = useState<ReadonlyMap<object, Sizes>>(new Map());
	const [boxes, setBoxes] = useState<ReadonlyMap<string, number>>(new Map());
	const [clipboard, setClipboard] = useState<string | null>(null);
	const longest = useMemo(() => (long ? longSample() : null), [long]);
	const nodes = useMemo(() => (longest ? [SHORT, longest, PLAIN_LONG] : [SHORT]), [longest]);
	const onHeights = useCallback(
		(block: object, measured: { layout: number; native: number; width?: number }) =>
			setSizes((previous) =>
				new Map(previous).set(block, {
					computed: measured.layout,
					native: measured.native,
					width: measured.width ?? 0,
				}),
			),
		[],
	);
	const onBox = useCallback(
		(key: string, height: number) => setBoxes((previous) => new Map(previous).set(key, height)),
		[],
	);
	const selection = useMemo<DocumentSelection>(
		() => ({ blocks: collectTreeBlocks(documentOf(nodes)), startThread: setAnchor, onHeights }),
		[nodes, onHeights],
	);

	const report = nodes
		.map((node) => {
			const measured = sizes.get(node);
			const selectableBox = boxes.get(`${node.id}:selectable`) ?? 0;
			const textBox = boxes.get(`${node.id}:text`) ?? 0;
			return `${node.id} (${node.value.split("\n").length} lines, ${node.value.length} units): computed ${round(measured?.computed ?? 0)} pt, native ${round(measured?.native ?? 0)} pt, native width ${round(measured?.width ?? 0)} pt; frame selectable ${round(selectableBox)} pt, Text ${round(textBox)} pt, difference ${round(selectableBox - textBox)} pt`;
		})
		.join("\n");

	return (
		<DocumentSelectionContext value={selection}>
			<SelectableBlockContext value={selectableBlock}>
				<Text size="sm" tone="muted">
					Selectable code, short sample in colour. Line 2 ends in three spaces on purpose, so a
					selection to its end runs three cells past the semicolon:
				</Text>
				<Sample node={SHORT} onBox={onBox} />
				<Pressable onPress={() => setLong((previous) => !previous)} className="py-2">
					<Text size="sm" tone="accent">
						{long
							? "Hide the long samples"
							: "Show the long samples (1,000 lines with tokens, 3,000 without)"}
					</Text>
				</Pressable>
				{longest ? (
					<>
						<Sample node={longest} onBox={onBox} />
						<Sample node={PLAIN_LONG} onBox={onBox} />
					</>
				) : null}
				<Text size="sm" testID="code-check-sizes">
					{report}
				</Text>
				<Pressable
					onPress={() => void readText().then(setClipboard)}
					className="py-2"
					testID="code-check-compare"
				>
					<Text size="sm" tone="accent">
						Compare clipboard
					</Text>
				</Pressable>
				<Text size="sm" testID="code-check-clipboard">
					{clipboard === null
						? "Copy part of the short sample, then Compare clipboard: the clipboard shows here as JSON."
						: `Clipboard ${JSON.stringify(clipboard)}, ${clipboard.length} units; substring of the short sample: ${clipboard !== "" && SHORT.value.includes(clipboard) ? "yes" : "no"}`}
				</Text>
				<Text size="sm" testID="code-check-anchor">
					{anchor
						? `Last Comment on code: heading ${JSON.stringify(anchor.heading)}, quote ${JSON.stringify(anchor.quote)}`
						: "Select code and choose Comment: the quote it would store shows here."}
				</Text>
			</SelectableBlockContext>
		</DocumentSelectionContext>
	);
}
