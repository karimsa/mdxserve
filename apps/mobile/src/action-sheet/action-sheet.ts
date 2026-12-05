import { createContext, use } from "react";
import { ActionSheetIOS } from "react-native";

/** A list of choices to show, as `ActionSheetIOS` takes it: the option at `cancelButtonIndex` cancels. */
export type ActionSheetRequest = {
	title?: string;
	options: string[];
	cancelButtonIndex: number;
};

/** Shows `request` and calls back with the index chosen; cancelling chooses `cancelButtonIndex`. */
export type ShowActionSheet = (
	request: ActionSheetRequest,
	onChoice: (index: number) => void,
) => void;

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
