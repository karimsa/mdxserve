import type { CodeColor, CodeRun } from "@mdxserve/client/document/code-runs";

/**
 * The class each code colour is drawn with: the web's code theme variables, which change with
 * the theme. `plain` is the block's own `text-code-fg`, so a plain run needs no class. Kept in
 * the app, not in @mdxserve/ui, whose sources the web's Tailwind build reads.
 */
export const CODE_COLOR_CLASSES: Readonly<Record<CodeColor, string | null>> = {
	plain: null,
	comment: "text-syntax-comment",
	punct: "text-syntax-punct",
	keyword: "text-syntax-keyword",
	string: "text-syntax-string",
	number: "text-syntax-number",
	function: "text-syntax-function",
	tag: "text-syntax-tag",
	attr: "text-syntax-attr",
};

/**
 * A run's classes: its colour, and its font style. JetBrains Mono is loaded at 400 and 500
 * only, so bold (Markdown headings in a fence) is the medium weight.
 */
export function codeRunClass(run: CodeRun): string | null {
	const classes = [
		CODE_COLOR_CLASSES[run.color],
		run.bold ? "font-medium" : null,
		run.italic ? "italic" : null,
		run.underline ? "underline" : null,
	].filter((name) => name !== null);
	return classes.length === 0 ? null : classes.join(" ");
}
