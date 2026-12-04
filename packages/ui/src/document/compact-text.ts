import { createContext } from "react";

/**
 * True inside a block that draws document nodes small, such as an API explorer's descriptions:
 * the app's paragraphs, list items and headings are then sized for a card, not for the page. The
 * web sizes them with its stylesheet and does not read this.
 */
export const CompactTextContext = createContext(false);

/** A compact block's prose: `--size-sm`, muted. */
export const COMPACT_PROSE =
	"font-sans text-[length:var(--size-sm)] leading-[1.55] text-text-muted";
/** A compact block's heading, at any level: the prose's size, bold. */
export const COMPACT_HEADING =
	"font-sans font-bold text-[length:var(--size-sm)] leading-[1.4] text-text-heading";
