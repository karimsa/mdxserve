import { createContext, use } from "react";
import { ActionSheetIOS } from "react-native";

/** A list of choices to show, as `ActionSheetIOS` takes it: the option at `cancelButtonIndex` cancels. */
export type ActionSheetRequest = {
	title?: string;
	options: string[];
	cancelButtonIndex: number;
};

/** A view on screen, read through React Native's element API: its box and its parent. */
export interface SubjectView {
	getBoundingClientRect(): { x: number; y: number; width: number; height: number };
	readonly parentElement: SubjectView | null;
}

/** A stretch of the screen from top to bottom, in points from the root view's top. */
interface Span {
	top: number;
	bottom: number;
}

/**
 * Scrolls whatever holds a list's subject so that `span` ends above `limit` (where the list
 * starts), by no more than keeps `span`'s top inside the scroller; `animated` false jumps there.
 * It may get only part of the way, at the end of what it holds. Returns whether it asked its
 * scroller to move: false when the span is already as high as it may go, or nothing scrolls.
 */
export type KeepAbove = (span: Span, limit: number, animated: boolean) => boolean;

/**
 * What a list of choices is about, which Android picks out on the dimmed screen while it shows
 * (a table cell): its view, and how to scroll it clear of the list (`SubjectScrollContext`, where
 * one is provided). iOS ignores it.
 */
export interface SheetSubject {
	view: SubjectView;
	keepAbove: KeepAbove | null;
}

/**
 * Shows `request` and calls back with the index chosen; cancelling chooses `cancelButtonIndex`.
 * `subject` is what the list is about, if anything.
 */
export type ShowActionSheet = (
	request: ActionSheetRequest,
	onChoice: (index: number) => void,
	subject?: SheetSubject | null,
) => void;

/**
 * How the scroller a list's subject sits in moves it clear of the list: set by whatever scrolls
 * (a document), read by the subject's owner (a table cell's menu). None elsewhere.
 */
export const SubjectScrollContext = createContext<KeepAbove | null>(null);

/** iOS's own action sheet, looked up when it is shown so the app calls it exactly as before. */
const showWithActionSheetIOS: ShowActionSheet = (request, onChoice) =>
	ActionSheetIOS.showActionSheetWithOptions(request, onChoice);

/**
 * How the app shows a list of choices: iOS's action sheet unless an `ActionSheetHost` provides
 * another (Android's, ActionSheetHost.android.tsx).
 */
export const ActionSheetContext = createContext<ShowActionSheet>(showWithActionSheetIOS);

/** The function that shows a list of choices on this platform. */
export function useActionSheet(): ShowActionSheet {
	return use(ActionSheetContext);
}

/**
 * Whether a list of choices is showing over the app: Android's host says so, for what must not
 * show under it (a document's floating button). iOS's action sheet is the system's, and nothing
 * there asks.
 */
export const ActionSheetShownContext = createContext(false);

/** Whether a list of choices is showing. */
export function useActionSheetShown(): boolean {
	return use(ActionSheetShownContext);
}
