/**
 * The style of a highlighted code run, as the server sends it in a code node's `tokens`
 * (packages/server/src/document/schema.ts) and the app reads it back
 * (`@mdxserve/client/document/code-runs`).
 *
 * A style names a colour token, never a colour, so a client draws it in the current theme and
 * a theme change needs no new tokens. The colours are the CSS variables the code theme
 * (code-theme.ts) colours tokens with.
 */

/**
 * Every colour a run can have, in wire order: a style's low four bits index this list.
 *
 * @internal Exported for its tests.
 */
export const CODE_COLORS = [
	"plain",
	"comment",
	"punct",
	"keyword",
	"string",
	"number",
	"function",
	"tag",
	"attr",
] as const;

export type CodeColor = (typeof CODE_COLORS)[number];

/** The CSS variable code-theme.ts gives each colour. `plain` is the block's own text colour. */
const COLOR_VARIABLES: Record<CodeColor, string> = {
	plain: "--code-fg",
	comment: "--syntax-comment",
	punct: "--syntax-punct",
	keyword: "--syntax-keyword",
	string: "--syntax-string",
	number: "--syntax-number",
	function: "--syntax-function",
	tag: "--syntax-tag",
	attr: "--syntax-attr",
};

/** Shiki's font style bits, which a style carries above its colour. */
export const FONT_ITALIC = 1;
export const FONT_BOLD = 2;
export const FONT_UNDERLINE = 4;

const FONT_BITS = FONT_ITALIC | FONT_BOLD | FONT_UNDERLINE;
const COLOR_BITS = 0b1111;
const FONT_SHIFT = 4;

/**
 * The colour a theme `foreground` such as `var(--syntax-keyword)` stands for. Anything else
 * (no colour, or one the theme does not use) is `plain`.
 */
export function colorOfForeground(foreground: string | undefined): CodeColor {
	if (foreground === undefined) return "plain";
	const variable = /^var\((--[\w-]+)\)$/.exec(foreground.trim())?.[1];
	return CODE_COLORS.find((color) => COLOR_VARIABLES[color] === variable) ?? "plain";
}

/** A run's style number: the colour's index, with Shiki's font style bits above it. */
export function encodeStyle(color: CodeColor, fontStyle: number): number {
	return CODE_COLORS.indexOf(color) | ((fontStyle & FONT_BITS) << FONT_SHIFT);
}

/** The colour and font style bits of a style number; null for one no server sends. */
export function decodeStyle(style: number): { color: CodeColor; fontStyle: number } | null {
	if (!Number.isInteger(style) || style < 0) return null;
	const color = CODE_COLORS[style & COLOR_BITS];
	const fontStyle = style >> FONT_SHIFT;
	if (color === undefined || (fontStyle & ~FONT_BITS) !== 0) return null;
	return { color, fontStyle };
}
