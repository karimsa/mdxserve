import { describe, expect, it, jest } from "@jest/globals";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { ActionSheetIOS } from "react-native";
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
import {
	CommentHighlightsContext,
	type CommentHighlights,
} from "@mdxserve/ui/document/comment-highlights";
import { DocumentEnvironmentProvider } from "@mdxserve/ui/document/environment";
import { NodeList } from "@mdxserve/ui/document/nodes";
import { ClipboardContext } from "@mdxserve/ui/primitives/clipboard";
import { appDocumentEnvironment } from "../src/document-environment";
import { DocumentSelectionContext } from "../src/selection/SelectableBlock";
import { CellMenu } from "../src/table-menu/CellMenu";

// Expo Go, the tests and a development build made before the module: no ContextMenu view.
jest.mock("../modules/context-menu", () => ({ ContextMenuView: null }));

const text = (value: string): InlineNode => ({ type: "text", value });

const TREE = {
	schemaVersion: 1,
	metadata: { openGraph: [] },
	toc: [],
	children: [
		{
			type: "section",
			id: "guide",
			level: 2,
			heading: [text("Guide")],
			children: [
				{
					type: "table",
					id: "sheet",
					persist: false,
					align: [null, null, null],
					head: [[text("Name")], [text("Share")], [text("Time")]],
					rows: [[[text("Alpha")], [text("12.5%")], [text("1500ms")]]],
				} as BlockNode,
			],
		},
	],
} as unknown as DocumentTree;

describe("a table cell's menu without the ContextMenu module", () => {
	it("opens the same items in an action sheet on a long press of a body cell", async () => {
		const sheet = jest
			.spyOn(ActionSheetIOS, "showActionSheetWithOptions")
			.mockImplementation(() => {});
		const copyText = jest.fn(async (_value: string) => {});
		const startThread = jest.fn();
		await render(
			<ClipboardContext value={copyText}>
				<BlockStateStorageContext value={createMemoryBlockStorage()}>
					<DocumentEnvironmentProvider value={appDocumentEnvironment}>
						<DocumentSelectionContext value={{ blocks: collectTreeBlocks(TREE), startThread }}>
							<CellMenuContext value={CellMenu}>
								<NodeList nodes={TREE.children as TreeNode[]} />
							</CellMenuContext>
						</DocumentSelectionContext>
					</DocumentEnvironmentProvider>
				</BlockStateStorageContext>
			</ClipboardContext>,
		);
		const cells = screen.getAllByTestId("cell-menu", { includeHiddenElements: true });
		// The three body cells; the headers keep their own press.
		expect(cells).toHaveLength(3);
		await fireEvent(cells[1], "longPress");
		const [options, choose] = sheet.mock.calls[0] as unknown as [
			{ options: string[]; cancelButtonIndex: number },
			(index: number) => void,
		];
		expect(options.options).toEqual([
			"Copy text: 12.5%",
			"Copy percentage: 12.5",
			"Copy fraction: 0.125",
			"Comment",
			"Cancel",
		]);
		expect(options.cancelButtonIndex).toBe(4);
		await act(async () => choose(2));
		expect(copyText).toHaveBeenCalledWith("0.125");
		await act(async () => choose(3));
		expect(startThread).toHaveBeenCalledWith({ heading: "Guide", block: "12.5%", quote: "12.5%" });
		// A duration's every unit, as the context menu has them.
		await fireEvent(cells[2], "longPress");
		const [durations, chooseDuration] = sheet.mock.calls[1] as unknown as [
			{ options: string[] },
			(index: number) => void,
		];
		expect(durations.options).toEqual([
			"Copy text: 1.5 s",
			"Copy milliseconds: 1500 ms",
			"Copy seconds: 1.5 s",
			"Copy minutes: 0.025 m",
			"Cancel",
		]);
		await act(async () => chooseDuration(3));
		expect(copyText).toHaveBeenLastCalledWith("0.025 m");
		sheet.mockRestore();
	});

	it("comments on a converted cell by its row and column, and a tap opens a cell's thread", async () => {
		const sheet = jest
			.spyOn(ActionSheetIOS, "showActionSheetWithOptions")
			.mockImplementation(() => {});
		const startThread = jest.fn();
		const pressHighlight = jest.fn();
		const ids = ["thread"];
		const highlights: CommentHighlights = {
			subscribe: () => () => {},
			highlightsOf: () => undefined,
			cellThreads: (table, row, column) =>
				table === "sheet" && row === 0 && column === 2 ? ids : undefined,
			activeThread: () => null,
			pressHighlight,
		};
		await render(
			<BlockStateStorageContext value={createMemoryBlockStorage()}>
				<DocumentEnvironmentProvider value={appDocumentEnvironment}>
					<CommentHighlightsContext value={highlights}>
						<DocumentSelectionContext
							value={{ blocks: collectTreeBlocks(TREE), startThread, cellAnchors: true }}
						>
							<CellMenuContext value={CellMenu}>
								<NodeList nodes={TREE.children as TreeNode[]} />
							</CellMenuContext>
						</DocumentSelectionContext>
					</CommentHighlightsContext>
				</DocumentEnvironmentProvider>
			</BlockStateStorageContext>,
		);
		const cells = screen.getAllByTestId("cell-menu", { includeHiddenElements: true });
		await fireEvent(cells[2], "longPress");
		const [options, choose] = sheet.mock.calls[0] as unknown as [
			{ options: string[] },
			(index: number) => void,
		];
		expect(options.options.slice(-3)).toEqual(["Show comment", "Comment", "Cancel"]);
		await act(async () => choose(options.options.length - 2));
		expect(startThread).toHaveBeenCalledWith(
			expect.objectContaining({
				quote: "1500ms",
				cell: expect.objectContaining({ table: "sheet" }),
			}),
		);
		await fireEvent.press(cells[2]);
		expect(pressHighlight).toHaveBeenCalledWith(["thread"]);
		await fireEvent.press(cells[1]);
		expect(pressHighlight).toHaveBeenCalledTimes(1);
		sheet.mockRestore();
	});
});
