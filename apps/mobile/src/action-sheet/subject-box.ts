import type { SheetSubject } from "./action-sheet";

/** A rectangle on screen, in points from the app's root view. */
export interface Box {
	x: number;
	y: number;
	width: number;
	height: number;
}

/**
 * The part of `subject` that is on screen: its box cut by each ancestor's, so a cell partly
 * scrolled out of its table's sideways scroller, or under the header at the top of the
 * document's list, is only the part the reader sees. Null when nothing of it shows, or when
 * the element API is absent (a renderer without it, as in the tests' stand-ins).
 */
export function visibleBox(subject: SheetSubject): Box | null {
	if (typeof subject.getBoundingClientRect !== "function") return null;
	const own = subject.getBoundingClientRect();
	let left = own.x;
	let top = own.y;
	let right = own.x + own.width;
	let bottom = own.y + own.height;
	for (let ancestor = subject.parentElement; ancestor; ancestor = ancestor.parentElement) {
		const rect = ancestor.getBoundingClientRect();
		left = Math.max(left, rect.x);
		top = Math.max(top, rect.y);
		right = Math.min(right, rect.x + rect.width);
		bottom = Math.min(bottom, rect.y + rect.height);
	}
	if (right <= left || bottom <= top) return null;
	return { x: left, y: top, width: right - left, height: bottom - top };
}
