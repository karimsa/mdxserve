import { createContext } from "react";

/**
 * The alignment of the column a cell is in, which the app's `DataTable` puts around a
 * renderer's cell node so that node (a Markdown cell's `CellText`) can align its own text: it is
 * a `Text` of its own, not nested in one that carries the alignment. Native only: the web's
 * table aligns its cells itself.
 */
export const CellAlignContext = createContext<"left" | "center" | "right">("left");
