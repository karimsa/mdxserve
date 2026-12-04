/**
 * Where a path may wrap, after a slash: a `<wbr>`, which find in page and copying leave out, as
 * a zero-width space would not.
 */
export function PathBreak() {
	return <wbr />;
}
