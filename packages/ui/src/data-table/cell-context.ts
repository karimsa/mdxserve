import { createContext } from "react";

/**
 * A table with more cells than this (header included) makes a body cell selectable only on its
 * first long press: each selectable cell is a native text view of its own. Set from the device
 * check (C14).
 */
export const EAGER_CELLS = 60;

/** What the app's `DataTable` tells a renderer's cell node (a Markdown cell's `CellText`). */
interface CellLayout {
	/** Its column's alignment: the node is a `Text` of its own and aligns its own text. */
	align: "left" | "center" | "right";
	/** A body cell of a table over `EAGER_CELLS`: selectable from its first long press only. */
	lazy: boolean;
}

/**
 * The cell a renderer's node is drawn in, which the app's `DataTable` puts around it. Native
 * only: the web's table aligns its cells itself and draws no native text views.
 */
export const CellContext = createContext<CellLayout>({ align: "left", lazy: false });
