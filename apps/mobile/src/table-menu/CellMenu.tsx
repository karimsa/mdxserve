import {
	cloneElement,
	isValidElement,
	useContext,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
	type ReactNode,
} from "react";
import { Linking, Pressable, processColor, type HostInstance } from "react-native";
import { useResolveClassNames } from "uniwind";
import type {
	CellMenuAction,
	CellMenuItem,
	CellMenuProps,
	CellPlace,
} from "@mdxserve/ui/data-table/cell-menu";
import {
	CommentHighlightsContext,
	type CommentHighlights,
} from "@mdxserve/ui/document/comment-highlights";
import { useDocumentEnvironment } from "@mdxserve/ui/document/environment";
import { contextMenuFormat, ContextMenuView, type MenuItemSpec } from "../../modules/context-menu";
import { SubjectScrollContext, useActionSheet } from "../action-sheet/action-sheet";
import { longPressTick } from "../haptics";
import { DocumentSelectionContext } from "../selection/SelectableBlock";
import { cellCommentAnchor } from "./cell-anchor";

/**
 * Each item with an id that says where it is: its index, and a submenu item's index within its
 * parent after a dot ("3.1").
 */
function withIds(items: readonly CellMenuItem[], prefix = ""): [string, CellMenuItem][] {
	return items.flatMap((item, index) => {
		const id = `${prefix}${index}`;
		const own: [string, CellMenuItem] = [id, item];
		return [own, ...withIds(item.children ?? [], `${id}.`)];
	});
}

/** The items as the native view reads them: `nest` false puts a submenu's items in its place. */
function specsOf(items: readonly CellMenuItem[], nest: boolean, prefix = ""): MenuItemSpec[] {
	return items.flatMap((item, index): MenuItemSpec[] => {
		const id = `${prefix}${index}`;
		if (item.children && !nest) return specsOf(item.children, nest, `${id}.`);
		return [
			{
				id,
				title: item.title,
				subtitle: item.subtitle,
				icon: item.icon,
				checked: item.checked,
				...(item.children ? { children: specsOf(item.children, nest, `${id}.`) } : {}),
			},
		];
	});
}

/** How an action sheet lists an item: its title and subtitle, ✓ when checked. */
const sheetOption = (item: CellMenuItem) =>
	`${item.subtitle ? `${item.title}: ${item.subtitle}` : item.title}${item.checked ? " ✓" : ""}`;

/** The rounding of a lifted cell, in points. */
const CORNER_RADIUS = 8;

const NO_SUBSCRIBE: CommentHighlights["subscribe"] = () => () => {};
const NO_THREADS: readonly string[] = [];

/** The open threads on a cell and whether the active thread is one, changing only when they do. */
function useCellThreads(highlights: CommentHighlights | null, cell: CellPlace) {
	const last = useRef<{ ids: readonly string[]; active: boolean }>({
		ids: NO_THREADS,
		active: false,
	});
	return useSyncExternalStore(highlights?.subscribe ?? NO_SUBSCRIBE, () => {
		const ids = highlights?.cellThreads(cell.table, cell.row, cell.column) ?? NO_THREADS;
		const current = highlights?.activeThread() ?? null;
		const active = current !== null && ids.includes(current);
		if (last.current.ids !== ids || last.current.active !== active) last.current = { ids, active };
		return last.current;
	});
}

/** The cell's box in the highlight's colour (the active thread's when it is one of them). */
function tinted(children: ReactNode, threads: { ids: readonly string[]; active: boolean }) {
	if (threads.ids.length === 0 || !isValidElement<{ className?: string }>(children))
		return children;
	const tint = threads.active ? "bg-comment-highlight-active" : "bg-comment-highlight";
	return cloneElement(children, { className: `${children.props.className ?? ""} ${tint}` });
}

/**
 * A table cell's menu (the table's `CellMenuContext` in the app): the table's items (Copy text,
 * the value's other forms, links, the sort orders), then Show comment on a cell with threads and
 * Comment where the reader may write and the cell takes one (`cellCommentAnchor`). A cell with
 * open threads is drawn in the highlight's colour, and a tap on a body cell then opens its thread
 * (a header's tap still sorts). In the development build a
 * touch and hold lifts the cell into the system context menu; elsewhere (Expo Go, an older
 * build, Android) a long press shows the same items in an action sheet (`useActionSheet`), a header's too (a tap still sorts
 * it), so a unit can be chosen there. A submenu (a header's Change unit) is the system's nested
 * menu on a build that reads menu format 2; a build that reads format 1 gets its items in its
 * place, and an action sheet opens a second sheet for it. On Android the long press ticks as the
 * sheet opens, and the sheet picks the cell out on a dimmed screen (`ActionSheetHost`), first
 * scrolling the document so the sheet does not cover it. VoiceOver gets every item that does
 * something as the cell's actions, a submenu's items among them.
 */
export function CellMenu({ items, onAction, cell, header, children }: CellMenuProps) {
	const selection = useContext(DocumentSelectionContext);
	const highlights = useContext(CommentHighlightsContext);
	const background = useResolveClassNames("bg-surface-card");
	const [unreadable, setUnreadable] = useState(false);
	const { openLink } = useDocumentEnvironment();
	const showActionSheet = useActionSheet();
	// The cell's own view, which an action sheet picks out where it can.
	const cellRef = useRef<HostInstance>(null);
	// How the document moves the cell clear of that sheet, where there is one.
	const keepAbove = useContext(SubjectScrollContext);

	const blocks = selection?.blocks ?? null;
	const startThread = selection?.startThread ?? null;
	const cellAnchors = selection?.cellAnchors ?? false;
	const threads = useCellThreads(highlights, cell);
	const { table, row, column, written } = cell;
	const anchor = useMemo(
		() =>
			blocks && startThread
				? cellCommentAnchor(blocks, { table, row, column, written }, cellAnchors)
				: null,
		[blocks, startThread, cellAnchors, table, row, column, written],
	);
	const all = useMemo<CellMenuItem[]>(() => {
		const extra: CellMenuItem[] = [];
		if (threads.ids.length > 0)
			extra.push({
				title: threads.ids.length === 1 ? "Show comment" : "Show comments",
				icon: "text.bubble.fill",
				action: { kind: "show-comment", threadIds: threads.ids },
			});
		if (anchor) extra.push({ title: "Comment", icon: "text.bubble", action: { kind: "comment" } });
		// An empty cell has no menu, unless a thread is still on it (its value was cleared).
		return [...items, ...extra];
	}, [items, threads, anchor]);

	const run = (action: CellMenuAction) => {
		if (action.kind === "comment") {
			if (anchor) startThread?.(anchor);
		} else if (action.kind === "show-comment") highlights?.pressHighlight(action.threadIds);
		else if (action.kind === "open") {
			if (openLink) openLink(action.href);
			else void Linking.openURL(action.href);
		} else onAction(action);
	};
	// Never a nested shape for a module that cannot read one.
	const specs = useMemo(() => specsOf(all, contextMenuFormat === 2), [all]);
	const byId = useMemo(() => new Map(withIds(all)), [all]);

	const box = tinted(children, threads);
	if (all.length === 0) return box;
	/** A body cell with threads opens one on a tap; a header's tap sorts. */
	const showThreads =
		!header && threads.ids.length > 0 ? () => highlights?.pressHighlight(threads.ids) : undefined;
	// The cell is one element to VoiceOver, read as its text (a header: as its sort button, which
	// activating still sorts), with the menu's items as its actions.
	const accessibility = {
		accessible: true,
		accessibilityRole: header ? ("button" as const) : undefined,
		accessibilityLabel: header ? header.label : all[0].subtitle,
		accessibilityActions: [
			...(header ? [{ name: "activate" }] : []),
			...[...byId]
				.filter(([, item]) => !item.children)
				.map(([id, item]) => ({
					name: id,
					label:
						item.label ??
						(item.subtitle && item.action.kind !== "copy"
							? `${item.title}: ${item.subtitle}`
							: item.title),
				})),
		],
		onAccessibilityAction: (event: { nativeEvent: { actionName: string } }) => {
			if (event.nativeEvent.actionName === "activate") header?.onActivate();
			const item = byId.get(event.nativeEvent.actionName);
			if (item && !item.children) run(item.action);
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
					const item = byId.get(event.nativeEvent.id);
					if (item && !item.children) run(item.action);
				}}
				onItemsError={() => setUnreadable(true)}
				testID="cell-menu"
				{...accessibility}
			>
				{showThreads ? (
					<Pressable className="grow" onPress={showThreads} accessible={false}>
						{box}
					</Pressable>
				) : (
					box
				)}
			</NativeMenu>
		);
	}
	// A sheet of `items`; a submenu's item opens a second sheet of its own items.
	const sheet = (choices: readonly CellMenuItem[]) =>
		showActionSheet(
			{ options: [...choices.map(sheetOption), "Cancel"], cancelButtonIndex: choices.length },
			(index) => {
				const item = choices[index];
				if (item?.children) sheet(item.children);
				else if (item) run(item.action);
			},
			cellRef.current ? { view: cellRef.current, keepAbove } : null,
		);
	const showSheet = () => {
		longPressTick();
		sheet(all);
	};
	// A header is its own sort button: its tap still sorts, and a long press on it opens the sheet.
	if (header)
		return isValidElement<{ onLongPress?: () => void; ref?: typeof cellRef }>(box)
			? cloneElement(box, { onLongPress: showSheet, ref: cellRef, ...accessibility })
			: box;
	return (
		<Pressable
			ref={cellRef}
			testID="cell-menu"
			onPress={showThreads}
			onLongPress={showSheet}
			{...accessibility}
		>
			{box}
		</Pressable>
	);
}
