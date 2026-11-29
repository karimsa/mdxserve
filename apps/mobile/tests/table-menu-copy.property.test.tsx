import { describe, expect, it, jest } from "@jest/globals";
import { render, screen } from "@testing-library/react-native";
import * as fc from "fast-check";
import "../src/global.css";
import { collectTreeBlocks } from "@mdxserve/client/comments/tree-blocks";
import type {
	BlockNode,
	DocumentTree,
	InlineNode,
	TreeNode,
} from "@mdxserve/client/document/tree-types";
import { createMemoryBlockStorage } from "@mdxserve/ui/block-state/storage";
import { BlockStateStorageContext } from "@mdxserve/ui/block-state/useBlockState";
import { CellMenuContext } from "@mdxserve/ui/data-table/cell-menu";
import { DocumentEnvironmentProvider } from "@mdxserve/ui/document/environment";
import { NodeList } from "@mdxserve/ui/document/nodes";
import { appDocumentEnvironment } from "../src/document-environment";
import { DocumentSelectionContext } from "../src/selection/SelectableBlock";
import { CellMenu } from "../src/table-menu/CellMenu";

/*
 * For any inline content of a Markdown table's header and body cell, the text a cell's Copy puts
 * on the pasteboard (and VoiceOver reads) is the text the cell draws: every string the rendered
 * cell holds, joined, without its leading and trailing space. A cell that draws no text offers no
 * Copy.
 */

jest.mock("../modules/context-menu", () => {
	const { createElement } = jest.requireActual<typeof import("react")>("react");
	return { ContextMenuView: (props: object) => createElement("ContextMenuView", props) };
});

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

/** Every string the rendered subtree draws, in order. */
function drawnText(tree: Host | string): string {
	if (typeof tree === "string") return tree;
	return (tree.children ?? []).map(drawnText).join("");
}

const WORDS = ["a", "Word", " ", "  ", "\n", "é", "👋🏽", "x_y"];
const value = fc
	.array(fc.constantFrom(...WORDS), { minLength: 1, maxLength: 3 })
	.map((parts) => parts.join(""));
const textNode = value.map((text): InlineNode => ({ type: "text", value: text }));

const element = (tag: string, children: InlineNode[], attrs: object = {}) =>
	({ type: "element", id: null, tag, attrs, children }) as unknown as InlineNode;
const component = (name: string, props: object, children: InlineNode[] = []) =>
	({ type: "component", id: null, name, props, children }) as unknown as InlineNode;

const leaf = fc.oneof(
	textNode,
	value.map((text): InlineNode => ({ type: "inlineCode", value: text })),
	fc.constant<InlineNode>({ type: "break" }),
	fc.constant(element("br", [])),
	fc.constant<InlineNode>({ type: "footnoteReference", label: "note" }),
	fc.constant<InlineNode>({ type: "image", src: "a.png", alt: "Alt text", title: null }),
	value.map((text) => component("Kbd", { children: text })),
	value.map((text) => component("Badge", { children: text })),
	value.map((text) => component("Tooltip", { content: "Hidden tip", children: text })),
);

const inline: fc.Arbitrary<InlineNode> = fc.letrec<{ node: InlineNode }>((tie) => ({
	node: fc.oneof(
		{ depthSize: "small", withCrossShrink: true },
		leaf,
		fc
			.tuple(
				fc.constantFrom("strong", "emphasis", "delete"),
				fc.array(tie("node"), { maxLength: 2 }),
			)
			.map(([type, children]) => ({ type, children }) as InlineNode),
		fc.array(tie("node"), { maxLength: 2 }).map((children): InlineNode => ({
			type: "link",
			href: "https://example.com/",
			title: null,
			children,
		})),
		fc
			.tuple(
				fc.constantFrom("a", "kbd", "span", "b", "sub", "mark"),
				fc.array(tie("node"), { maxLength: 2 }),
			)
			.map(([tag, children]) =>
				element(tag, children, tag === "a" ? { href: "https://example.com/a" } : {}),
			),
		fc
			.array(tie("node"), { minLength: 1, maxLength: 2 })
			.map((children) => component("Badge", {}, children)),
	),
})).node;

const cell = fc.array(inline, { maxLength: 3 });

function documentOf(head: InlineNode[], body: InlineNode[]): DocumentTree {
	const table = {
		type: "table",
		id: "t",
		persist: false,
		align: [null],
		head: [head],
		rows: [[body]],
	} as unknown as BlockNode;
	return {
		schemaVersion: 1,
		metadata: { openGraph: [] },
		toc: [],
		children: [
			{
				type: "section",
				id: "s",
				level: 2,
				heading: [{ type: "text", value: "S" }],
				children: [table],
			},
		],
	} as unknown as DocumentTree;
}

async function draw(tree: DocumentTree) {
	await render(
		<BlockStateStorageContext value={createMemoryBlockStorage()}>
			<DocumentEnvironmentProvider value={appDocumentEnvironment}>
				<DocumentSelectionContext value={{ blocks: collectTreeBlocks(tree), startThread: null }}>
					<CellMenuContext value={CellMenu}>
						<NodeList nodes={tree.children as TreeNode[]} />
					</CellMenuContext>
				</DocumentSelectionContext>
			</DocumentEnvironmentProvider>
		</BlockStateStorageContext>,
	);
}

describe("a table cell's Copy over generated inline content", () => {
	it("copies exactly the text the cell draws, and is what VoiceOver reads", async () => {
		await fc.assert(
			fc.asyncProperty(cell, cell, async (head, body) => {
				await draw(documentOf(head, body));
				const menus = hosts(screen.toJSON()).filter((host) => host.type === "ContextMenuView");
				const drawn = menus.map((menu) => drawnText(menu).trim());
				const copied = menus.map((menu) => {
					const [first] = menu.props.items as { title: string; subtitle?: string }[];
					return first?.title === "Copy text" ? (first.subtitle ?? "") : "";
				});
				expect(copied).toEqual(drawn);
				// The header always has its sort items; the body cell has a menu only when it shows text.
				const bodyCell = hosts(screen.toJSON()).find(
					(host) => host.props.testID === "data-table-t-cell-0-0",
				)!;
				const bodyText = drawnText(bodyCell).trim();
				expect(menus).toHaveLength(bodyText === "" ? 1 : 2);
				if (bodyText !== "") expect(menus[1].props.accessibilityLabel).toBe(bodyText);
			}),
			{ numRuns: 80 },
		);
	});
});
