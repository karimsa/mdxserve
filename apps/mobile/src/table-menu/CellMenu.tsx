import { cloneElement, isValidElement, useContext, useMemo, useState } from "react";
import { ActionSheetIOS, Linking, Platform, Pressable, processColor } from "react-native";
import { useResolveClassNames } from "uniwind";
import type {
	CellMenuAction,
	CellMenuItem,
	CellMenuProps,
} from "@mdxserve/ui/data-table/cell-menu";
import { CommentMarksContext } from "@mdxserve/ui/document/comment-marks";
import { useDocumentEnvironment } from "@mdxserve/ui/document/environment";
import { ContextMenuView } from "../../modules/context-menu";
import { useBlockMarks } from "../selection/block-marks";
import { DocumentSelectionContext } from "../selection/SelectableBlock";
import { wholeCellAnchor } from "./cell-anchor";

/** The rounding of a lifted cell, in points. */
const CORNER_RADIUS = 8;

/**
 * A table cell's menu (the table's `CellMenuContext` in the app): the table's items (Copy text,
 * the value's other forms, links, the sort orders), then Show comment on a highlighted cell and Comment on a
 * Markdown cell the web anchors as shown, where the reader may write. In the development build a
 * touch and hold lifts the cell into the system context menu; elsewhere (Expo Go, an older
 * build) a long press shows the same items in an action sheet, a header's too (a tap still sorts
 * it), so a unit can be chosen there. VoiceOver gets them as the cell's actions.
 */
export function CellMenu({ items, onAction, block, header, children }: CellMenuProps) {
	const selection = useContext(DocumentSelectionContext);
	const marks = useContext(CommentMarksContext);
	const background = useResolveClassNames("bg-surface-card");
	const [unreadable, setUnreadable] = useState(false);
	const { openLink } = useDocumentEnvironment();

	const blocks = selection?.blocks ?? null;
	const startThread = selection?.startThread ?? null;
	const position = block && blocks ? blocks.positionOf(block) : undefined;
	const sources = position === undefined ? undefined : blocks?.blocks[position]?.sources;
	const blockMarks = useBlockMarks(marks, sources);
	const all = useMemo<CellMenuItem[]>(() => {
		const threadIds = [
			...new Set(
				[...blockMarks.marks.values()].flatMap((list) => (list ?? []).map((mark) => mark.threadId)),
			),
		];
		const extra: CellMenuItem[] = [];
		if (threadIds.length > 0)
			extra.push({
				title: threadIds.length === 1 ? "Show comment" : "Show comments",
				icon: "text.bubble.fill",
				action: { kind: "show-comment", threadIds },
			});
		const anchor = block && blocks && startThread ? wholeCellAnchor(blocks, block) : null;
		if (anchor) extra.push({ title: "Comment", icon: "text.bubble", action: { kind: "comment" } });
		return items.length === 0 ? [] : [...items, ...extra];
	}, [items, blockMarks, block, blocks, startThread]);

	const run = (action: CellMenuAction) => {
		if (action.kind === "comment") {
			const anchor = block && blocks ? wholeCellAnchor(blocks, block) : null;
			if (anchor) startThread?.(anchor);
		} else if (action.kind === "show-comment") marks?.pressMark(action.threadIds);
		else if (action.kind === "open") {
			if (openLink) openLink(action.href);
			else void Linking.openURL(action.href);
		} else onAction(action);
	};
	const specs = useMemo(
		() =>
			all.map((item, index) => ({
				id: String(index),
				title: item.title,
				subtitle: item.subtitle,
				icon: item.icon,
				checked: item.checked,
			})),
		[all],
	);

	if (all.length === 0) return children;
	// The cell is one element to VoiceOver, read as its text (a header: as its sort button, which
	// activating still sorts), with the menu's items as its actions.
	const accessibility = {
		accessible: true,
		accessibilityRole: header ? ("button" as const) : undefined,
		accessibilityLabel: header ? header.label : all[0].subtitle,
		accessibilityActions: [
			...(header ? [{ name: "activate" }] : []),
			...all.map((item, index) => ({
				name: String(index),
				label:
					item.subtitle && item.action.kind !== "copy"
						? `${item.title}: ${item.subtitle}`
						: item.title,
			})),
		],
		onAccessibilityAction: (event: { nativeEvent: { actionName: string } }) => {
			if (event.nativeEvent.actionName === "activate") header?.onActivate();
			const item = all[Number(event.nativeEvent.actionName)];
			if (item) run(item.action);
		},
	};

	if (ContextMenuView && !unreadable) {
		const NativeMenu = ContextMenuView;
		const color = processColor(background.backgroundColor as string);
		return (
			<NativeMenu
				items={specs}
				previewColor={typeof color === "number" ? color : undefined}
				cornerRadius={CORNER_RADIUS}
				onAction={(event) => {
					const item = all[Number(event.nativeEvent.id)];
					if (item) run(item.action);
				}}
				onItemsError={() => setUnreadable(true)}
				testID="cell-menu"
				{...accessibility}
			>
				{children}
			</NativeMenu>
		);
	}
	if (Platform.OS !== "ios") return children;
	const showSheet = () =>
		ActionSheetIOS.showActionSheetWithOptions(
			{
				options: [
					...all.map(
						(item) =>
							`${item.subtitle ? `${item.title}: ${item.subtitle}` : item.title}${item.checked ? " ✓" : ""}`,
					),
					"Cancel",
				],
				cancelButtonIndex: all.length,
			},
			(index) => {
				const item = all[index];
				if (item) run(item.action);
			},
		);
	// A header is its own sort button: its tap still sorts, and a long press on it opens the sheet.
	if (header)
		return isValidElement<{ onLongPress?: () => void }>(children)
			? cloneElement(children, { onLongPress: showSheet, ...accessibility })
			: children;
	return (
		<Pressable testID="cell-menu" onLongPress={showSheet} {...accessibility}>
			{children}
		</Pressable>
	);
}
