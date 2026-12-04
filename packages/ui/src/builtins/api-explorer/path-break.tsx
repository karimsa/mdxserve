/**
 * Where a path may wrap, after a slash: a zero-width space, so a long path breaks at a slash
 * rather than in the middle of a segment. The app's text is not selectable for copying, so the
 * space never reaches a clipboard; the web's is a `<wbr>` (path-break.web.tsx).
 */
export function PathBreak() {
	return "​";
}
