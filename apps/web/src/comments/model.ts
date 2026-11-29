import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { CommentThread } from "@karimsa/mdxserve/src/comments/schema";
import { useMediaQuery } from "../hooks";
import { DESKTOP_MEDIA } from "../platform";
import { shellInfo } from "../router";
import { openSectionAtom } from "../state";
import { revealElement } from "../document/reveal";
import { resolutionPosition, type Resolution } from "@mdxserve/client/comments/anchor";
import type * as CellsModule from "./cells";
import { commentActions, useDocThreads, type CommentActions } from "./data";
import { collectDoc, findArticle, resolveIndexOf, resolveInDom } from "./dom";
import { clearHighlights, setHighlights, threadAtPoint, type HighlightEntry } from "./highlights";
import {
	activeThreadAtom,
	commentsOpenAtom,
	commentsSheetOpenAtom,
	draftAtom,
	popoverThreadAtom,
	replyDraftsAtom,
} from "./state";

export interface ThreadView {
	resolution: Resolution;
	/** Document position for ordering; see `resolutionPosition`. */
	position: number;
	range: Range | null;
	scrollTarget: Element | null;
	/** Which table cell the thread is on ("Search · Monthly cost"), once `cells.ts` has loaded. */
	label?: string | null;
	/** The cell anchor a write gives a thread anchored by text that was found on a cell. */
	upgrade?: CellUpgrade;
	/** The note on a thread on a table cell whose value changed, or whose cell was not found. */
	note?: string;
}

type Cells = typeof CellsModule;
type CellUpgrade = NonNullable<CellsModule.CellResolution["upgrade"]>;

let cellsChunk: Promise<Cells> | null = null;
/** Table cell comments (`cells.ts`), in a chunk of their own: loaded once, the first time a page needs them. */
export function loadCells(): Promise<Cells> {
	cellsChunk ??= import("./cells");
	return cellsChunk;
}

/** Resolves one thread: with the page's tables once `cells.ts` is here, by its text until then. */
function viewOf(
	cells: Cells | null,
	doc: ReturnType<typeof collectDoc>,
	index: ReturnType<typeof resolveIndexOf>,
	anchor: CommentThread["anchor"],
): ThreadView {
	const found = cells
		? cells.resolveWithCells(doc, index, anchor)
		: resolveInDom(doc, index, anchor);
	return { ...found, position: resolutionPosition(found.resolution) };
}

export interface CommentsModel {
	path: string;
	threads: CommentThread[];
	/** Resolution of every unresolved thread. Resolved threads are not resolved against the page. */
	views: ReadonlyMap<string, ThreadView>;
	openCount: number;
	/** Restricted server: the panel reads, nothing writes. */
	readOnly: boolean;
	/** A section editor is open in this tab: every writing control is disabled (S10). */
	writesDisabled: boolean;
	/** The panel and its TopBar button exist for this doc. */
	available: boolean;
	actions: CommentActions;
	/** Makes a thread active in the list and scrolls the doc to it. */
	selectThread: (id: string) => void;
	/** The thread shown in the popover: desktop with the sidebar closed only, else null. */
	popoverId: string | null;
	showPopover: (id: string) => void;
	closePopover: () => void;
	/** Docks the sidebar with this thread active and closes the popover. */
	openInSidebar: (id: string) => void;
}

/** Panel visibility, switching between the persisted desktop sidebar and the transient phone sheet. */
export function useCommentsPanel() {
	const isDesktop = useMediaQuery(DESKTOP_MEDIA, true);
	const [railOpen, setRailOpen] = useAtom(commentsOpenAtom);
	const [sheetOpen, setSheetOpen] = useAtom(commentsSheetOpenAtom);
	const open = isDesktop ? railOpen : sheetOpen;
	const setOpen = useCallback(
		(next: boolean) => (isDesktop ? setRailOpen(next) : setSheetOpen(next)),
		[isDesktop, setRailOpen, setSheetOpen],
	);
	return { isDesktop, open, setOpen, sidebarOpen: isDesktop && railOpen };
}

function scrollToView(view: ThreadView | undefined, isDesktop: boolean): void {
	if (!view) return;
	const rangeRect = view.range?.getBoundingClientRect();
	const rect =
		rangeRect && (rangeRect.width > 0 || rangeRect.height > 0)
			? rangeRect
			: view.scrollTarget?.getBoundingClientRect();
	if (!rect) return;
	const topbar = document.querySelector("header")?.getBoundingClientRect().height ?? 48;
	// The phone sheet covers the bottom 70% of the screen; centre in what is left.
	const bottom = isDesktop ? window.innerHeight : window.innerHeight * 0.3;
	const room = bottom - topbar;
	const offset = Math.max(topbar + 16, topbar + (room - rect.height) / 2);
	window.scrollTo({ top: Math.max(0, rect.top + window.scrollY - offset), behavior: "smooth" });
}

/**
 * The comments state for the open doc: its threads, where each one lands on the
 * page, the highlights, and click-to-focus. Mount once, in AppShell.
 * `renderVersion` changes whenever DocumentView reports a render.
 */
export function useCommentsModel(path: string | null, renderVersion: number): CommentsModel {
	const { threads } = useDocThreads(path);
	const editing = useAtomValue(openSectionAtom) !== null;
	const [views, setViews] = useState<ReadonlyMap<string, ThreadView>>(new Map());
	const [cells, setCells] = useState<Cells | null>(null);
	const [activeId, setActiveId] = useAtom(activeThreadAtom);
	const setDraft = useSetAtom(draftAtom);
	const setSheetOpen = useSetAtom(commentsSheetOpenAtom);
	const setRailOpen = useSetAtom(commentsOpenAtom);
	const [popoverThread, setPopoverThread] = useAtom(popoverThreadAtom);
	const setReplyDrafts = useSetAtom(replyDraftsAtom);
	const { isDesktop, sidebarOpen } = useCommentsPanel();
	const readOnly = shellInfo.permissions === "restricted";

	// Another doc starts clean.
	useEffect(() => {
		setActiveId(null);
		setDraft(null);
		setSheetOpen(false);
		setPopoverThread(null);
		setReplyDrafts({});
	}, [path, setActiveId, setDraft, setSheetOpen, setPopoverThread, setReplyDrafts]);

	// Bumped when a tab panel is shown or hidden, so anchors re-resolve.
	const [visibility, setVisibility] = useState(0);
	useEffect(() => {
		const article = findArticle();
		if (!article) return;
		// A table's rows also change on the reader's sort and filter, which move or replace the
		// cells a thread's highlight is on.
		const observer = new MutationObserver((records) => {
			if (
				records.some(
					(record) =>
						record.type === "attributes" ||
						(record.target as Element).closest?.("[data-table-id] tbody"),
				)
			)
				setVisibility((count) => count + 1);
		});
		observer.observe(article, {
			attributes: true,
			attributeFilter: ["inert", "aria-hidden", "hidden"],
			childList: true,
			subtree: true,
		});
		return () => observer.disconnect();
	}, [path, renderVersion]);

	// Resolve after the thread list changes, after DocumentView renders, and when a
	// section editor closes. While one is open its DOM is the editor's, so keep
	// the last answer rather than flash everything to "detached".
	useEffect(() => {
		if (path === null || editing) return;
		const article = findArticle();
		if (!article) {
			setViews(new Map());
			return;
		}
		// Threads on a page with a table, or on a cell, need the table cell chunk; until it is
		// here they are resolved by their text, and again once it arrives.
		const open = threads.filter((thread) => !thread.resolved);
		if (
			!cells &&
			open.length > 0 &&
			(open.some((thread) => thread.anchor.cell) || article.querySelector("[data-table-id]"))
		)
			void loadCells().then((loaded) => setCells(() => loaded));
		const doc = collectDoc(article);
		const index = cells ? cells.cellsIndexOf(doc, path) : resolveIndexOf(doc);
		const next = new Map<string, ThreadView>();
		for (const thread of open) next.set(thread.id, viewOf(cells, doc, index, thread.anchor));
		setViews(next);
	}, [path, threads, renderVersion, editing, visibility, cells]);

	useEffect(() => {
		const entries: HighlightEntry[] = [];
		for (const [threadId, view] of views) {
			if (view.range) entries.push({ threadId, range: view.range });
		}
		setHighlights(entries, activeId);
	}, [views, activeId]);
	useEffect(() => clearHighlights, []);

	// A click on highlighted text focuses that thread: in the sidebar when it is open,
	// else in the popover (desktop) or the sheet (phone).
	useEffect(() => {
		if (path === null) return;
		function onClick(event: MouseEvent) {
			if (event.button !== 0 || event.defaultPrevented) return;
			const target = event.target instanceof Element ? event.target : null;
			if (!target?.closest("article.mdx-prose")) return;
			if (target.closest("a, button, input, textarea, [data-editing]")) return;
			if (window.getSelection()?.isCollapsed === false) return;
			const id = threadAtPoint(event.clientX, event.clientY);
			if (!id) return;
			setActiveId(id);
			if (!isDesktop) {
				setSheetOpen(true);
				// The sheet covers the tapped text; once its scroll space is in place,
				// bring the anchor into the part of the page it leaves uncovered.
				requestAnimationFrame(() => scrollToView(views.get(id), isDesktop));
			} else if (!sidebarOpen) setPopoverThread(id);
		}
		document.addEventListener("click", onClick);
		return () => document.removeEventListener("click", onClick);
	}, [path, isDesktop, sidebarOpen, views, setActiveId, setSheetOpen, setPopoverThread]);

	const actions = useMemo(() => commentActions(path ?? ""), [path]);
	const selectThread = useCallback(
		(id: string) => {
			setActiveId(id);
			const reveal = (view: ThreadView | undefined) => {
				// An anchor in an unselected tab has no box until its tab is shown.
				const target = view?.scrollTarget;
				if (target) revealElement(target, () => scrollToView(view, isDesktop));
				else scrollToView(view, isDesktop);
			};
			const known = views.get(id);
			// Resolved threads are not kept in `views`; find this one on demand.
			const thread = threads.find((candidate) => candidate.id === id);
			const article = findArticle();
			if (known || !thread || !article || path === null) return reveal(known);
			const find = (loaded: Cells | null) => {
				const doc = collectDoc(article);
				const index = loaded ? loaded.cellsIndexOf(doc, path) : resolveIndexOf(doc);
				reveal(viewOf(loaded, doc, index, thread.anchor));
			};
			// A cell's thread is found by its row and column, never by its text alone.
			if (cells || !thread.anchor.cell) find(cells);
			else
				void loadCells().then((loaded) => {
					setCells(() => loaded);
					find(loaded);
				});
		},
		[setActiveId, views, threads, isDesktop, cells, path],
	);

	const showPopover = useCallback(
		(id: string) => {
			setActiveId(id);
			setPopoverThread(id);
		},
		[setActiveId, setPopoverThread],
	);
	const closePopover = useCallback(() => {
		setPopoverThread(null);
		setActiveId(null);
	}, [setPopoverThread, setActiveId]);
	const openInSidebar = useCallback(
		(id: string) => {
			setPopoverThread(null);
			setRailOpen(true);
			setActiveId(id);
		},
		[setPopoverThread, setRailOpen, setActiveId],
	);

	const openCount = threads.filter((thread) => !thread.resolved).length;
	return {
		path: path ?? "",
		threads,
		views,
		openCount,
		readOnly,
		writesDisabled: readOnly || editing,
		available: path !== null && (!readOnly || threads.length > 0),
		actions,
		selectThread,
		popoverId: isDesktop && !sidebarOpen ? popoverThread : null,
		showPopover,
		closePopover,
		openInSidebar,
	};
}
