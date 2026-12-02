import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
	resolutionPosition,
	type AnchorFields,
	type Resolution,
} from "@mdxserve/client/comments/anchor";
import { cellLabel, cellUpgrade, resolveThread } from "@mdxserve/client/comments/cells";
import { replyDraftOf, withReplyDraft, type ReplyDrafts } from "@mdxserve/client/comments/drafts";
import { highlightsOf, type Highlight } from "@mdxserve/client/comments/highlights";
import {
	groupThreads,
	type CommentThread,
	type GroupedThreads,
} from "@mdxserve/client/comments/threads";
import { collectTreeBlocks, type TreeBlocks } from "@mdxserve/client/comments/tree-blocks";
import type { TabStep } from "@mdxserve/client/document/document-index";
import type { DocumentTree } from "@mdxserve/client/document/tree-types";
import type { CommentHighlights } from "@mdxserve/ui/document/comment-highlights";
import type { DocumentRows } from "../document/rows";

/** The highlights and row markers the document's text reads, outside React state so a change redraws only what it touches. */
export interface CommentsStore extends CommentHighlights {
	/** The open threads placed in a list row, in document order. */
	rowThreads(row: number): readonly string[] | undefined;
	/** The reader tapped a row's comment marker. */
	pressRow(row: number): void;
}

const EMPTY: readonly string[] = [];

function sameHighlights(left: readonly Highlight[], right: readonly Highlight[]): boolean {
	return (
		left.length === right.length &&
		left.every(
			(highlight, index) =>
				highlight.start === right[index].start &&
				highlight.end === right[index].end &&
				highlight.threadId === right[index].threadId,
		)
	);
}

function sameIds(left: readonly string[], right: readonly string[]): boolean {
	return left.length === right.length && left.every((id, index) => id === right[index]);
}

/** A cell's key in the store: its table's id, its row in the data ("head" for the header), its column. */
function cellKey(table: string, row: number | null, column: number): string {
	return JSON.stringify([table, row ?? "head", column]);
}

function createStore(handlers: {
	current: { pressHighlight(ids: readonly string[]): void; pressRow(row: number): void };
}) {
	const listeners = new Set<() => void>();
	let highlights = new Map<object, readonly Highlight[]>();
	let rows = new Map<number, readonly string[]>();
	let cells = new Map<string, readonly string[]>();
	let active: string | null = null;
	const notify = () => {
		for (const listener of [...listeners]) listener();
	};
	const store: CommentsStore & {
		update(
			next: Map<object, Highlight[]>,
			nextRows: Map<number, string[]>,
			nextCells: Map<string, string[]>,
		): void;
		setActive(id: string | null): void;
	} = {
		subscribe(listener) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		highlightsOf: (source) => highlights.get(source),
		cellThreads: (table, row, column) => cells.get(cellKey(table, row, column)),
		activeThread: () => active,
		pressHighlight: (ids) => handlers.current.pressHighlight(ids),
		rowThreads: (row) => rows.get(row),
		pressRow: (row) => handlers.current.pressRow(row),
		update(next, nextRows, nextCells) {
			// An unchanged node keeps its array, so its text does not redraw.
			const kept = new Map<object, readonly Highlight[]>();
			for (const [source, list] of next) {
				const previous = highlights.get(source);
				kept.set(source, previous && sameHighlights(previous, list) ? previous : list);
			}
			const keptRows = new Map<number, readonly string[]>();
			for (const [row, ids] of nextRows) {
				const previous = rows.get(row);
				keptRows.set(row, previous && sameIds(previous, ids) ? previous : ids);
			}
			const keptCells = new Map<string, readonly string[]>();
			for (const [cell, ids] of nextCells) {
				const previous = cells.get(cell);
				keptCells.set(cell, previous && sameIds(previous, ids) ? previous : ids);
			}
			highlights = kept;
			rows = keptRows;
			cells = keptCells;
			notify();
		},
		setActive(id) {
			if (active === id) return;
			active = id;
			notify();
		},
	};
	return store;
}

/** Where choosing a thread moves the document: a list row and the tabs to select on the way. */
interface Place {
	row: number;
	tabSteps: readonly TabStep[];
}

function placeOf(resolution: Resolution, blocks: TreeBlocks, rows: DocumentRows): Place | null {
	if (resolution.state === "detached") return null;
	if (resolution.state === "cell" || resolution.state === "table") {
		const table = blocks.tables.find((candidate) => candidate.model.id === resolution.table);
		const row = table ? rows.rowOfNode.get(table.container) : undefined;
		return row === undefined || !table ? null : { row, tabSteps: table.tabSteps };
	}
	if (resolution.block === -1) return { row: 0, tabSteps: [] };
	const block = blocks.blocks[resolution.block];
	const row = block ? rows.rowOfNode.get(block.container) : undefined;
	return row === undefined ? null : { row, tabSteps: block.tabSteps };
}

/** A thread the panel was opened on from the document; `count` tells one request from the next. */
interface FocusRequest {
	id: string;
	count: number;
}

/** A thread being started on text the reader selected: its anchor, and the comment typed so far. */
export interface Draft {
	anchor: AnchorFields;
	body: string;
}

export interface CommentsModel {
	threads: readonly CommentThread[];
	/** The document's blocks in the web's block model, which anchors are made from and found in. */
	blocks: TreeBlocks | null;
	grouped: GroupedThreads;
	/** Where each open thread's anchor was found. */
	resolutions: ReadonlyMap<string, Resolution>;
	/** Which table cell a thread is on ("Search · Monthly cost"), or null. */
	cellLabelOf(thread: CommentThread): string | null;
	/**
	 * The cell anchor to send with a write to a thread anchored by text that was found on a
	 * table cell, so it is found by row and column from then on; undefined otherwise.
	 */
	upgradeOf(thread: CommentThread): ReturnType<typeof cellUpgrade>;
	store: CommentsStore;
	open: boolean;
	setOpen(open: boolean): void;
	tab: "open" | "resolved";
	setTab(tab: "open" | "resolved"): void;
	activeId: string | null;
	/** Makes a thread active and moves the document to its text (KA4). */
	selectThread(id: string): void;
	/** The thread a highlight or a row marker opened the panel on: the panel scrolls to it and VoiceOver moves to it. */
	focusRequest: FocusRequest | null;
	/** Unsent reply text by thread; it lives as long as the document screen. */
	replyDrafts: ReplyDrafts;
	setReplyDraft(threadId: string, text: string): void;
	/** Drops a thread's unsent text once it was sent, unless the reader typed more meanwhile. */
	clearReplyDraft(threadId: string, sent: string): void;
	/**
	 * Edits being made, by `edit:<thread>:<message>`: the field's text, kept here so choosing
	 * another thread (which folds this one away) does not lose it.
	 */
	edits: ReadonlyMap<string, string>;
	/** Opens, changes or (with null) closes an edit. */
	setEdit(key: string, text: string | null): void;
	/** Closes an edit once it was saved, unless the reader changed it meanwhile. */
	closeEdit(key: string, saved: string): void;
	/** The writes being saved, by key (`reply:<thread>`, `edit:<thread>:<message>`, `resolve:<thread>`). */
	pending: ReadonlySet<string>;
	/**
	 * Runs a write under `key`. A view that remounts mid-save still sees it as pending, and a
	 * second press while it runs sends nothing (it resolves to null).
	 */
	send<Result>(key: string, task: () => Promise<Result>): Promise<Result | null>;
	/** The new thread being written, shown at the top of the Open threads. */
	draft: Draft | null;
	/**
	 * Opens the comments on a new thread for `anchor`, the text the reader selected. A draft
	 * already open takes the new anchor and keeps its typed text.
	 */
	startDraft(anchor: AnchorFields): void;
	setDraftBody(body: string): void;
	cancelDraft(): void;
	/**
	 * Draft `sent` was saved as thread `threadId`, which becomes the active one. The draft closes
	 * unless the reader changed it (typed more, selected other text) while it was on its way.
	 */
	finishDraft(threadId: string, sent: Draft): void;
}

/**
 * The comments state of the open document: its threads, where each one's text is in the tree
 * (the web's block model, `collectTreeBlocks`, resolved by the web's `resolveAnchor`), the
 * highlights and row markers they draw, and the panel. The panel starts closed.
 */
export function useCommentsModel({
	tree,
	rows,
	threads,
	revealRow,
}: {
	tree: DocumentTree | undefined;
	rows: DocumentRows | null;
	threads: readonly CommentThread[];
	revealRow(row: number, tabSteps: readonly TabStep[]): void;
}): CommentsModel {
	const [open, setOpen] = useState(false);
	const [tab, setTab] = useState<"open" | "resolved">("open");
	const [activeId, setActiveId] = useState<string | null>(null);
	const [focusRequest, setFocusRequest] = useState<FocusRequest | null>(null);
	const [replyDrafts, setReplyDrafts] = useState<ReplyDrafts>({});
	const setReplyDraft = useCallback(
		(threadId: string, text: string) =>
			setReplyDrafts((previous) => withReplyDraft(previous, threadId, text)),
		[],
	);
	const [edits, setEdits] = useState<ReadonlyMap<string, string>>(new Map());
	const setEdit = useCallback((key: string, text: string | null) => {
		setEdits((previous) => {
			const next = new Map(previous);
			if (text === null) next.delete(key);
			else next.set(key, text);
			return next;
		});
	}, []);
	const closeEdit = useCallback((key: string, saved: string) => {
		setEdits((previous) => {
			if (previous.get(key) !== saved) return previous;
			const next = new Map(previous);
			next.delete(key);
			return next;
		});
	}, []);
	const clearReplyDraft = useCallback(
		(threadId: string, sent: string) =>
			setReplyDrafts((previous) =>
				replyDraftOf(previous, threadId) === sent
					? withReplyDraft(previous, threadId, "")
					: previous,
			),
		[],
	);
	const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
	const running = useRef(new Set<string>());
	const send = useCallback(async <Result>(key: string, task: () => Promise<Result>) => {
		if (running.current.has(key)) return null;
		running.current.add(key);
		setPending(new Set(running.current));
		try {
			return await task();
		} finally {
			running.current.delete(key);
			setPending(new Set(running.current));
		}
	}, []);
	const [draft, setDraft] = useState<Draft | null>(null);
	const startDraft = useCallback((anchor: AnchorFields) => {
		setDraft((previous) => ({ anchor, body: previous?.body ?? "" }));
		setActiveId(null);
		setTab("open");
		setOpen(true);
	}, []);
	const setDraftBody = useCallback(
		(body: string) => setDraft((previous) => (previous ? { ...previous, body } : previous)),
		[],
	);
	const cancelDraft = useCallback(() => setDraft(null), []);
	const finishDraft = useCallback((threadId: string, sent: Draft) => {
		setDraft((previous) =>
			previous && previous.body === sent.body && previous.anchor === sent.anchor ? null : previous,
		);
		setActiveId(threadId);
		setFocusRequest((previous) => ({ id: threadId, count: (previous?.count ?? 0) + 1 }));
	}, []);
	const setPanelOpen = useCallback((next: boolean) => {
		setOpen(next);
		if (!next) setFocusRequest(null);
	}, []);

	const blocks = useMemo(() => (tree ? collectTreeBlocks(tree) : null), [tree]);
	const resolutions = useMemo(() => {
		const found = new Map<string, Resolution>();
		if (!blocks) return found;
		for (const thread of threads)
			if (!thread.resolved) found.set(thread.id, resolveThread(thread.anchor, blocks.index));
		return found;
	}, [blocks, threads]);
	const grouped = useMemo(
		() => groupThreads(threads, viewsOf(resolutions)),
		[threads, resolutions],
	);

	const handlers = useRef({
		pressHighlight: (_: readonly string[]) => {},
		pressRow: (_: number) => {},
	});
	const [store] = useState(() => createStore(handlers));

	// Every open thread's highlights, and the open threads each row holds, in document order.
	useEffect(() => {
		const rowThreads = new Map<number, string[]>();
		const cellThreads = new Map<string, string[]>();
		for (const thread of grouped.open) {
			const resolution = resolutions.get(thread.id);
			if (resolution?.state !== "cell") continue;
			const key = cellKey(resolution.table, resolution.row, resolution.column);
			const list = cellThreads.get(key);
			if (list) list.push(thread.id);
			else cellThreads.set(key, [thread.id]);
		}
		if (blocks && rows)
			for (const thread of grouped.open) {
				const resolution = resolutions.get(thread.id);
				if (!resolution || (resolution.state === "section" && resolution.block === -1)) continue;
				const place = placeOf(resolution, blocks, rows);
				if (!place) continue;
				const list = rowThreads.get(place.row);
				if (list) list.push(thread.id);
				else rowThreads.set(place.row, [thread.id]);
			}
		store.update(blocks ? highlightsOf(blocks, resolutions) : new Map(), rowThreads, cellThreads);
	}, [store, blocks, rows, resolutions, grouped]);

	useEffect(() => store.setActive(activeId), [store, activeId]);

	// A thread that is gone (resolved elsewhere stays: it moves tabs) is no longer active.
	useEffect(() => {
		if (activeId !== null && !threads.some((thread) => thread.id === activeId)) setActiveId(null);
	}, [threads, activeId]);

	const selectThread = useCallback(
		(id: string) => {
			setActiveId(id);
			const thread = threads.find((candidate) => candidate.id === id);
			if (!thread || !blocks || !rows) return;
			// A resolved thread is not resolved against the document until the reader chooses it.
			const resolution = resolutions.get(id) ?? resolveThread(thread.anchor, blocks.index);
			const place = placeOf(resolution, blocks, rows);
			if (place) revealRow(place.row, place.tabSteps);
		},
		[threads, blocks, rows, resolutions, revealRow],
	);

	/** Opens the panel on the Open tab with one of `ids` active: the active one if it is among them. */
	const showOneOf = useCallback(
		(ids: readonly string[]) => {
			if (ids.length === 0) return;
			const byPosition = [...ids].sort((left, right) => {
				const leftResolution = resolutions.get(left);
				const rightResolution = resolutions.get(right);
				return (
					(leftResolution ? resolutionPosition(leftResolution) : Infinity) -
					(rightResolution ? resolutionPosition(rightResolution) : Infinity)
				);
			});
			const current = store.activeThread();
			const chosen = current !== null && ids.includes(current) ? current : byPosition[0];
			setActiveId(chosen);
			setFocusRequest((previous) => ({ id: chosen, count: (previous?.count ?? 0) + 1 }));
			setTab("open");
			setOpen(true);
		},
		[resolutions, store],
	);
	// A resolved thread is found in the document only when it is asked about.
	const resolutionOf = useCallback(
		(thread: CommentThread) =>
			resolutions.get(thread.id) ??
			(blocks ? resolveThread(thread.anchor, blocks.index) : undefined),
		[resolutions, blocks],
	);
	const cellLabelOf = useCallback(
		(thread: CommentThread) =>
			cellLabel(thread.anchor, resolutionOf(thread), blocks?.index ?? null),
		[resolutionOf, blocks],
	);
	const upgradeOf = useCallback(
		(thread: CommentThread) =>
			blocks ? cellUpgrade(thread.anchor, resolutionOf(thread), blocks.index) : undefined,
		[resolutionOf, blocks],
	);
	handlers.current = {
		pressHighlight: showOneOf,
		pressRow: (row) => showOneOf(store.rowThreads(row) ?? EMPTY),
	};

	return {
		threads,
		blocks,
		grouped,
		resolutions,
		cellLabelOf,
		upgradeOf,
		store,
		open,
		setOpen: setPanelOpen,
		tab,
		setTab,
		activeId,
		selectThread,
		focusRequest,
		replyDrafts,
		setReplyDraft,
		clearReplyDraft,
		edits,
		setEdit,
		closeEdit,
		pending,
		send,
		draft,
		startDraft,
		setDraftBody,
		cancelDraft,
		finishDraft,
	};
}

function viewsOf(resolutions: ReadonlyMap<string, Resolution>) {
	const views = new Map<string, { resolution: Resolution }>();
	for (const [id, resolution] of resolutions) views.set(id, { resolution });
	return views;
}
