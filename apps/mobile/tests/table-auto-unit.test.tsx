import { describe, expect, it, jest } from "@jest/globals";
import { act, render, screen, within } from "@testing-library/react-native";
import { Uniwind } from "uniwind";
import "../src/global.css";
import { createMemoryBlockStorage } from "@mdxserve/ui/block-state/storage";
import { BlockStateStorageContext } from "@mdxserve/ui/block-state/useBlockState";
import { TableNumbersContext, type TableNumbers } from "@mdxserve/ui/data-table/number-display";
import { DocumentEnvironmentProvider } from "@mdxserve/ui/document/environment";
import { ClipboardContext } from "@mdxserve/ui/primitives/clipboard";
import { appDocumentEnvironment } from "../src/document-environment";
import { collectTreeBlocks } from "@mdxserve/client/comments/tree-blocks";
import type { DocumentTree, TreeNode } from "@mdxserve/client/document/tree-types";
import { CellMenuContext } from "@mdxserve/ui/data-table/cell-menu";
import { NodeList } from "@mdxserve/ui/document/nodes";
import { CellMenu } from "../src/table-menu/CellMenu";
import { DocumentSelectionContext } from "../src/selection/SelectableBlock";

/** The sample server's table check (sample-server/checks/tables.mdx), as the generator recorded it. */
const TREE = jest.requireActual<{ documents: Record<string, { document: DocumentTree }> }>(
	"../assets/generated/sample-server/checks.json",
).documents["/sample/Developer checks/tables.mdx"].document;
const SELECTION = { blocks: collectTreeBlocks(TREE), startThread: () => {}, cellAnchors: true };

/** The check's Markdown table's id, which the server derives from the table. */
const MARKDOWN = ((): string => {
	const found = JSON.stringify(TREE).match(/"type":"table","id":"([^"]+)"/);
	if (!found) throw new Error("The table check has no Markdown table");
	return found[1];
})();

// The development build's context menu view, as a host element, reading menu format 2.
jest.mock("../modules/context-menu", () => {
	const { createElement } = jest.requireActual<typeof import("react")>("react");
	return {
		ContextMenuView: (props: object) => createElement("ContextMenuView", props),
		contextMenuFormat: 2,
	};
});

/** The Developer checks' table check under the reader's Tables setting. */
async function draw(numbers: TableNumbers) {
	const view = (value: TableNumbers) => (
		<ClipboardContext value={jest.fn(async (_text: string) => {})}>
			<BlockStateStorageContext value={createMemoryBlockStorage()}>
				<DocumentEnvironmentProvider value={appDocumentEnvironment}>
					<TableNumbersContext value={value}>
						<DocumentSelectionContext value={SELECTION}>
							<CellMenuContext value={CellMenu}>
								<NodeList nodes={TREE.children as TreeNode[]} />
							</CellMenuContext>
						</DocumentSelectionContext>
					</TableNumbersContext>
				</DocumentEnvironmentProvider>
			</BlockStateStorageContext>
		</ClipboardContext>
	);
	const result = await render(view(numbers));
	return (next: TableNumbers) => act(async () => result.rerender(view(next)));
}

/** A table's header text and each body cell's text, column by column. */
function table(id: string) {
	const header = (index: number) =>
		within(screen.getByTestId(`data-table-${id}-header-${index}`))
			.getAllByText(/./)
			.map((node) => node.props.children)
			.flat()
			.join("");
	const column = (index: number) =>
		screen.getAllByTestId(new RegExp(`^data-table-${id}-cell-\\d+-${index}$`)).map((cell) =>
			within(cell)
				.queryAllByText(/./)
				.map((node) => node.props.children)
				.join(""),
		);
	return { header, column };
}

describe.each(["light", "dark"] as const)("the automatic unit in the table check (%s)", (theme) => {
	it("shows the Markdown table's durations in s and sizes in KB, so no value reads 0", async () => {
		Uniwind.setTheme(theme);
		await draw({ round: true, places: 2 });
		const markdown = table(MARKDOWN);
		// Before: 0.02 m, 0 m, 1.5 m and 0 MB, 0 MB, 1.5 MB.
		expect(markdown.header(3)).toContain("· s");
		expect(markdown.column(3)).toEqual(["1.5 s", "0.25 s", "90 s"]);
		expect(markdown.header(4)).toContain("· KB");
		expect(markdown.column(4)).toEqual(["2 KB", "0.5 KB", "1,536 KB"]);
	});

	it("follows the decimal places live, with 2 when rounding is off", async () => {
		Uniwind.setTheme(theme);
		const redraw = await draw({ round: true, places: 2 });
		const markdown = table(MARKDOWN);
		await redraw({ round: true, places: 0 });
		// 250 ms would read 0 s, so durations fall to ms; 512 B rounds up to 1 KB, so sizes stay.
		expect(markdown.header(3)).toContain("· ms");
		expect(markdown.column(3)).toEqual(["1,500 ms", "250 ms", "90,000 ms"]);
		expect(markdown.column(4)).toEqual(["2 KB", "1 KB", "1,536 KB"]);
		await redraw({ round: false, places: 0 });
		expect(markdown.header(3)).toContain("· s");
		expect(markdown.column(3)).toEqual(["1.5 s", "0.25 s", "90 s"]);
		expect(markdown.column(4)).toEqual(["2 KB", "0.5 KB", "1,536 KB"]);
	});

	it("says how to change a unit, and a header's Change unit is a submenu", async () => {
		Uniwind.setTheme(theme);
		await draw({ round: true, places: 2 });
		expect(
			screen.getByText(/choose Change unit to show the column in a unit of your own/),
		).toBeOnTheScreen();
		type Host = { type: string; props: Record<string, any>; children: unknown[] | null };
		const all = (node: unknown): Host[] =>
			!node || typeof node !== "object"
				? []
				: Array.isArray(node)
					? node.flatMap(all)
					: [node as Host, ...all((node as Host).children ?? [])];
		const header = all(screen.toJSON()).find(
			(host) =>
				host.type === "ContextMenuView" &&
				String(host.props.accessibilityLabel).startsWith("Size column header"),
		)?.props as { items: { title: string; children?: unknown[] }[] } | undefined;
		const change = header?.items.find((item) => item.title === "Change unit");
		expect(change?.children).toHaveLength(7);
	});
});
