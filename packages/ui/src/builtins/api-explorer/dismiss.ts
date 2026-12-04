import type { RefObject } from "react";

/**
 * Closes an open menu or card when the reader presses outside it or presses Escape. In the app
 * nothing needs it: a menu is the system's action sheet, which closes itself, and the difference
 * card's modal layer closes on a tap outside it (Popover.tsx). The web's is dismiss.web.ts.
 */
export function useDismiss(
	_open: boolean,
	_inside: ReadonlyArray<RefObject<unknown>>,
	_onDismiss: (returnFocus: boolean) => void,
): void {}
