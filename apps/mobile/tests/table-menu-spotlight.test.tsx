import { describe, expect, it, jest } from "@jest/globals";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { Pressable, Text as NativeText, View } from "react-native";
import "../src/global.css";
import { collectTreeBlocks } from "@mdxserve/client/comments/tree-blocks";
import type { BlockNode, DocumentTree, TreeNode } from "@mdxserve/client/document/tree-types";
import { createMemoryBlockStorage } from "@mdxserve/ui/block-state/storage";
import { BlockStateStorageContext } from "@mdxserve/ui/block-state/useBlockState";
import { CellMenuContext } from "@mdxserve/ui/data-table/cell-menu";
import { DocumentEnvironmentProvider } from "@mdxserve/ui/document/environment";
import { NodeList } from "@mdxserve/ui/document/nodes";
import {
	ActionSheetContext,
	useActionSheet,
	type SheetSubject,
	type ShowActionSheet,
} from "../src/action-sheet/action-sheet";
import { ActionSheetHost } from "../src/action-sheet/ActionSheetHost.android";
import { visibleBox } from "../src/action-sheet/subject-box";
import { appDocumentEnvironment } from "../src/document-environment";
import { longPressTick } from "../src/haptics";
import * as androidHaptics from "../src/haptics.android";
import { DocumentSelectionContext } from "../src/selection/SelectableBlock";
import { CellMenu } from "../src/table-menu/CellMenu";

jest.mock("../modules/context-menu", () => ({ ContextMenuView: null }));
jest.mock("../src/haptics", () => ({ longPressTick: jest.fn() }));
jest.mock("expo-haptics", () => ({
	AndroidHaptics: { Long_Press: "long-press" },
	performAndroidHapticsAsync: jest.fn(async () => {}),
}));

/** What the Material sheet was last drawn with. */
const sheetProps: { scrimColor?: unknown }[] = [];

// Compose views have no stand-in under jest: plain views that keep the sheet's props and run a
// list item's `clickable` on a press.
jest.mock("@expo/ui/jetpack-compose", () => {
	const {
		Pressable: Press,
		View: Box,
		Text: Words,
	} = jest.requireActual<typeof import("react-native")>("react-native");
	const ListItem = ({
		children,
		modifiers,
	}: {
		children: ReactNode;
		modifiers?: { onPress: () => void }[];
	}) =>
		modifiers?.[0] ? (
			<Press testID="sheet-option" onPress={modifiers[0].onPress}>
				{children}
			</Press>
		) : (
			<Box>{children}</Box>
		);
	ListItem.HeadlineContent = ({ children }: { children: ReactNode }) => <Box>{children}</Box>;
	return {
		Host: ({ children }: { children: ReactNode }) => <Box>{children}</Box>,
		ModalBottomSheet: (props: {
			children: ReactNode;
			scrimColor?: unknown;
			onDismissRequest: () => void;
		}) => {
			sheetProps.push({ scrimColor: props.scrimColor });
			return (
				<Box testID="sheet">
					<Press testID="sheet-outside" onPress={props.onDismissRequest} />
					{props.children}
				</Box>
			);
		},
		ListItem,
		Text: ({ children }: { children: ReactNode }) => <Words>{children}</Words>,
	};
});
jest.mock("@expo/ui/jetpack-compose/modifiers", () => ({
	clickable: (onPress: () => void) => ({ onPress }),
}));

/** An element as React Native's element API gives it: its box and its parent. */
function element(
	box: { x: number; y: number; width: number; height: number },
	parentElement: SheetSubject | null = null,
): SheetSubject {
	return { getBoundingClientRect: () => box, parentElement };
}

describe("the part of a list's subject on screen", () => {
	it("is its box cut by every ancestor's", () => {
		const screenBox = element({ x: 0, y: 0, width: 400, height: 800 });
		const list = element({ x: 0, y: 72, width: 400, height: 660 }, screenBox);
		const scroller = element({ x: 16, y: 40, width: 360, height: 200 }, list);
		expect(visibleBox(element({ x: 300, y: 60, width: 120, height: 48 }, scroller))).toEqual({
			x: 300,
			y: 72,
			width: 76,
			height: 36,
		});
		expect(visibleBox(element({ x: 380, y: 100, width: 50, height: 40 }, scroller))).toBeNull();
	});

	it("is unknown without the element API", () => {
		expect(visibleBox({ parentElement: null } as unknown as SheetSubject)).toBeNull();
	});
});

/** A control that opens a list of two choices, about `subject` when one is given. */
function Opener({
	subject,
	onChoice,
}: {
	subject?: SheetSubject;
	onChoice: (index: number) => void;
}) {
	const show = useActionSheet();
	return (
		<Pressable
			testID="opener"
			onPress={() =>
				show({ options: ["Copy", "Comment", "Cancel"], cancelButtonIndex: 2 }, onChoice, subject)
			}
		>
			<NativeText>Open</NativeText>
		</Pressable>
	);
}

describe("Android's list of choices about a table cell", () => {
	it("dims the screen around the cell while it shows, and stops when it closes", async () => {
		sheetProps.length = 0;
		const onChoice = jest.fn();
		const cell = element({ x: 120, y: 300, width: 96, height: 49 });
		await render(
			<ActionSheetHost>
				<Opener subject={cell} onChoice={onChoice} />
			</ActionSheetHost>,
		);
		expect(screen.queryByTestId("action-sheet-spotlight")).toBeNull();

		await act(async () => fireEvent.press(screen.getByTestId("opener")));
		expect(
			screen.getByTestId("action-sheet-spotlight", { includeHiddenElements: true }),
		).toBeTruthy();
		const ring = screen.getByTestId("action-sheet-subject", { includeHiddenElements: true });
		expect(ring).toHaveStyle({ left: 120, top: 300, width: 96, height: 49 });
		// The sheet's own scrim would dim the cell too.
		expect(sheetProps.at(-1)?.scrimColor).toBe("transparent");

		await act(async () => fireEvent.press(screen.getAllByTestId("sheet-option")[0]));
		expect(onChoice).toHaveBeenCalledWith(0);
		expect(
			screen.queryByTestId("action-sheet-spotlight", { includeHiddenElements: true }),
		).toBeNull();
		expect(screen.queryByTestId("sheet")).toBeNull();

		// A tap outside (or a swipe, or back: the sheet's dismiss request) closes both too.
		await act(async () => fireEvent.press(screen.getByTestId("opener")));
		await act(async () => fireEvent.press(screen.getByTestId("sheet-outside")));
		expect(onChoice).toHaveBeenLastCalledWith(2);
		expect(
			screen.queryByTestId("action-sheet-spotlight", { includeHiddenElements: true }),
		).toBeNull();
	});

	it("keeps Material's scrim and dims nothing itself for a list about no view", async () => {
		sheetProps.length = 0;
		await render(
			<ActionSheetHost>
				<View>
					<Opener onChoice={jest.fn()} />
				</View>
			</ActionSheetHost>,
		);
		await act(async () => fireEvent.press(screen.getByTestId("opener")));
		expect(screen.getByTestId("sheet")).toBeTruthy();
		expect(sheetProps.at(-1)?.scrimColor).toBeUndefined();
		expect(
			screen.queryByTestId("action-sheet-spotlight", { includeHiddenElements: true }),
		).toBeNull();
	});
});

const TREE = {
	schemaVersion: 1,
	metadata: { openGraph: [] },
	toc: [],
	children: [
		{
			type: "table",
			id: "sheet",
			persist: false,
			align: [null, null],
			head: [[{ type: "text", value: "Name" }], [{ type: "text", value: "Share" }]],
			rows: [[[{ type: "text", value: "Alpha" }], []]],
		} as unknown as BlockNode,
	],
} as unknown as DocumentTree;

describe("a touch and hold on a table cell", () => {
	it("ticks once as its list opens, passes the cell as the list's subject, and not for an empty cell", async () => {
		const tick = jest.mocked(longPressTick);
		tick.mockClear();
		const show = jest.fn<ShowActionSheet>();
		await render(
			<ActionSheetContext value={show}>
				<BlockStateStorageContext value={createMemoryBlockStorage()}>
					<DocumentEnvironmentProvider value={appDocumentEnvironment}>
						<DocumentSelectionContext
							value={{ blocks: collectTreeBlocks(TREE), startThread: jest.fn() }}
						>
							<CellMenuContext value={CellMenu}>
								<NodeList nodes={TREE.children as TreeNode[]} />
							</CellMenuContext>
						</DocumentSelectionContext>
					</DocumentEnvironmentProvider>
				</BlockStateStorageContext>
			</ActionSheetContext>,
		);
		const cells = screen.getAllByTestId("cell-menu", { includeHiddenElements: true });
		await fireEvent(cells[0], "longPress");
		expect(tick).toHaveBeenCalledTimes(1);
		expect(show).toHaveBeenCalledTimes(1);
		expect(show.mock.calls[0]?.[2]).toBeTruthy();
		// An empty cell with nothing to offer has no menu and no long press.
		expect(cells).toHaveLength(1);
	});

	it("is Android's long-press feedback on Android and nothing on iOS", async () => {
		const { AndroidHaptics, performAndroidHapticsAsync } =
			jest.requireMock<typeof import("expo-haptics")>("expo-haptics");
		jest.mocked(performAndroidHapticsAsync).mockClear();
		// The platform-neutral file is what iOS (and the rest of these tests) loads.
		jest.requireActual<typeof import("../src/haptics")>("../src/haptics").longPressTick();
		expect(performAndroidHapticsAsync).not.toHaveBeenCalled();
		androidHaptics.longPressTick();
		expect(performAndroidHapticsAsync).toHaveBeenCalledTimes(1);
		expect(performAndroidHapticsAsync).toHaveBeenCalledWith(AndroidHaptics.Long_Press);
	});
});
