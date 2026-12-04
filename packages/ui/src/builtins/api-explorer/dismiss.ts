import type { RefObject } from "react";

/**
 * Closes an open menu or card when the reader presses outside it or presses Escape. In the app
 * a menu closes when an item is chosen or its trigger is pressed again; the web's is
 * dismiss.web.ts.
 */
export function useDismiss(
	_open: boolean,
	_inside: ReadonlyArray<RefObject<unknown>>,
	_onDismiss: (returnFocus: boolean) => void,
): void {}
