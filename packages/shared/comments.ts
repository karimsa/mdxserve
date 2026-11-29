import type { CellAnchor } from "./cell-anchor";
import {
	commentAnchorSchema,
	commentThreadSchema,
	MAX_ANCHOR_HEADING,
	MAX_ANCHOR_TEXT,
	MAX_MESSAGE_BODY,
	MAX_MESSAGES_PER_THREAD,
	normalizeText,
	type CellUpgrade,
	type CommentAnchor,
	type CommentAuthor,
	type CommentThread,
} from "./comments-schema";

/**
 * The rules of a comment write, shared by the server (which applies an edit to a document's
 * YAML frontmatter, `packages/server/src/comments/frontmatter.ts`) and the app's sample server
 * (which applies it to a JSON thread list with `applyCommentEdit`). A builder checks and
 * normalizes a caller's input once; the edit it returns is made against the current threads,
 * so the ids it draws are free in them.
 */

/**
 * A cell anchor to give a thread that has none, in the same write as the edit. Its `cell` is
 * written as given (`storedCell` orders and normalizes it); `block` and `quote` replace the
 * anchor's.
 */
export type UpgradeEdit = { cell: Record<string, unknown>; block: string; quote: string };

/** An anchor as it is written: texts normalized and cut to their limits. */
type StoredAnchor = Omit<CommentAnchor, "cell"> & { cell?: Record<string, unknown> };

export type AddThreadEdit = {
	kind: "add-thread";
	thread: Omit<CommentThread, "anchor"> & { anchor: StoredAnchor };
};

export type CommentsEdit =
	| AddThreadEdit
	| {
			kind: "add-message";
			threadId: string;
			message: { id: string; author: CommentAuthor; body: string; createdAt?: string };
			upgrade?: UpgradeEdit;
	  }
	| {
			kind: "edit-message";
			threadId: string;
			messageId: string;
			body: string;
			editedAt: string;
			upgrade?: UpgradeEdit;
	  }
	| { kind: "set-resolved"; threadId: string; resolved: boolean; upgrade?: UpgradeEdit };

type InvalidInput = { kind: "invalid-input"; message: string };

/** How a builder draws ids and reads the clock: the server and the app each bring their own. */
export interface EditContext {
	/** A comment id (`COMMENT_ID_PATTERN`) that is not in `taken`. */
	newId(taken: ReadonlySet<string>): string;
	/** The current time as an ISO 8601 string. */
	now(): string;
}

/** A checked edit, made against the document's current threads when it is written. */
export type PreparedEdit<Edit extends CommentsEdit = CommentsEdit> =
	{ kind: "ok"; edit: (threads: readonly CommentThread[]) => Edit } | InvalidInput;

/** The failure for a message body that is blank or too long, else undefined. */
function invalidBody(body: string): InvalidInput | undefined {
	if (body.trim() === "") return { kind: "invalid-input", message: "A comment cannot be empty" };
	if (body.length > MAX_MESSAGE_BODY)
		return {
			kind: "invalid-input",
			message: `A comment cannot exceed ${MAX_MESSAGE_BODY} characters`,
		};
	return undefined;
}

function takeLast(text: string, limit: number): string {
	let start = 0;
	for (const char of text) {
		if (text.length - start <= limit) break;
		start += char.length;
	}
	return text.slice(start);
}

function takeFirst(text: string, limit: number): string {
	let end = 0;
	for (const char of text) {
		if (end + char.length > limit) break;
		end += char.length;
	}
	return text.slice(0, end);
}

/**
 * A cell anchor as it is written: texts normalized (ids are kept as given), context entries
 * left empty by that dropped, `occurrence: 1` left out, and keys in the documented order.
 * The schema's limits were checked on the input and normalizing only shortens a text.
 */
function storedCell(cell: CellAnchor): Record<string, unknown> {
	const column: Record<string, unknown> = {};
	if (cell.column.key !== undefined) column.key = cell.column.key;
	column.label = normalizeText(cell.column.label);
	column.index = cell.column.index;
	const stored: Record<string, unknown> = { version: cell.version, table: cell.table, column };
	if (cell.row) {
		const row: Record<string, unknown> = { id: normalizeText(cell.row.id) };
		if (cell.row.occurrence !== 1) row.occurrence = cell.row.occurrence;
		row.index = cell.row.index;
		stored.row = row;
	}
	stored.context = cell.context.flatMap((entry) => {
		const label = normalizeText(entry.column);
		if (label === "") return [];
		return [
			entry.value === undefined
				? { column: label }
				: { column: label, value: normalizeText(entry.value) },
		];
	});
	return stored;
}

const BLANK_UPGRADE: InvalidInput = {
	kind: "invalid-input",
	message: "A table cell's value cannot be empty",
};

/** The upgrade as an edit writes it, or the failure for a blank value. */
function upgradeEdit(
	upgrade: CellUpgrade | undefined,
): { ok: true; edit?: UpgradeEdit } | { ok: false } {
	if (!upgrade) return { ok: true };
	const normalized = normalizeText(upgrade.value);
	if (normalized === "") return { ok: false };
	return {
		ok: true,
		edit: {
			cell: storedCell(upgrade.cell),
			block: takeLast(normalized, MAX_ANCHOR_TEXT),
			quote: takeFirst(normalized, MAX_ANCHOR_TEXT),
		},
	};
}

/**
 * Starts a thread. With `anchor.cell` the thread is on a table cell; whether that cell exists
 * is not checked (text is not either: the document may change before the write).
 */
export function addThreadEdit(
	input: {
		anchor: { heading: string | null; block: string; quote: string; cell?: CellAnchor };
		body: string;
	},
	context: EditContext,
): PreparedEdit<AddThreadEdit> {
	const invalid = invalidBody(input.body);
	if (invalid) return invalid;
	const anchor: CommentAnchor = {
		heading: input.anchor.heading === null ? null : normalizeText(input.anchor.heading),
		block: takeLast(normalizeText(input.anchor.block), MAX_ANCHOR_TEXT),
		quote: takeFirst(normalizeText(input.anchor.quote), MAX_ANCHOR_TEXT),
	};
	if (anchor.block === "" || anchor.quote === "")
		return { kind: "invalid-input", message: "A comment must be anchored to some text" };
	if (
		anchor.heading !== null &&
		(anchor.heading === "" || anchor.heading.length > MAX_ANCHOR_HEADING)
	)
		return {
			kind: "invalid-input",
			message: `A heading anchor must be 1 to ${MAX_ANCHOR_HEADING} characters`,
		};
	const cell = input.anchor.cell === undefined ? undefined : storedCell(input.anchor.cell);
	const stored: StoredAnchor = cell === undefined ? anchor : { ...anchor, cell };
	const checked = commentAnchorSchema.safeParse(stored);
	if (!checked.success || (cell !== undefined && checked.data.cell === undefined))
		return { kind: "invalid-input", message: "The comment anchor is not valid" };
	return {
		kind: "ok",
		edit: (threads) => ({
			kind: "add-thread",
			thread: {
				id: context.newId(new Set(threads.map((thread) => thread.id))),
				anchor: stored,
				resolved: false,
				messages: [
					{
						id: context.newId(new Set()),
						author: "human",
						body: input.body,
						createdAt: context.now(),
					},
				],
			},
		}),
	};
}

/**
 * `upgrade`, here and on `editMessageEdit` and `resolveEdit`, gives a thread with a text anchor
 * the cell anchor a client found it on, in the same write; a thread that already has a `cell`
 * (even one this version cannot read) keeps it.
 */
export function replyEdit(
	input: { threadId: string; body: string; upgrade?: CellUpgrade },
	context: EditContext,
): PreparedEdit {
	const invalid = invalidBody(input.body);
	if (invalid) return invalid;
	const upgrade = upgradeEdit(input.upgrade);
	if (!upgrade.ok) return BLANK_UPGRADE;
	return {
		kind: "ok",
		edit: (threads) => {
			const thread = threads.find((candidate) => candidate.id === input.threadId);
			return {
				kind: "add-message",
				threadId: input.threadId,
				message: {
					id: context.newId(new Set(thread?.messages.map((message) => message.id))),
					author: "human",
					body: input.body,
					createdAt: context.now(),
				},
				upgrade: upgrade.edit,
			};
		},
	};
}

export function editMessageEdit(
	input: { threadId: string; messageId: string; body: string; upgrade?: CellUpgrade },
	context: EditContext,
): PreparedEdit {
	const invalid = invalidBody(input.body);
	if (invalid) return invalid;
	const upgrade = upgradeEdit(input.upgrade);
	if (!upgrade.ok) return BLANK_UPGRADE;
	return {
		kind: "ok",
		edit: () => ({
			kind: "edit-message",
			threadId: input.threadId,
			messageId: input.messageId,
			body: input.body,
			editedAt: context.now(),
			upgrade: upgrade.edit,
		}),
	};
}

export function resolveEdit(input: {
	threadId: string;
	resolved: boolean;
	upgrade?: CellUpgrade;
}): PreparedEdit {
	const upgrade = upgradeEdit(input.upgrade);
	if (!upgrade.ok) return BLANK_UPGRADE;
	return {
		kind: "ok",
		edit: () => ({
			kind: "set-resolved",
			threadId: input.threadId,
			resolved: input.resolved,
			upgrade: upgrade.edit,
		}),
	};
}

type ApplyCommentEditResult =
	| { kind: "ok"; threads: CommentThread[] }
	| { kind: "thread-not-found" }
	| { kind: "thread-full" }
	| { kind: "message-not-found" }
	| { kind: "not-editable" };

/**
 * A written thread as the server's reader would read it back: through the thread schema, which
 * fills defaults and drops a `cell` it cannot read. A thread that fails the schema is left out,
 * as the reader leaves it out of a file.
 */
function readBack(raw: unknown): CommentThread | undefined {
	const parsed = commentThreadSchema.safeParse(raw);
	return parsed.success ? parsed.data : undefined;
}

function withUpgrade(anchor: object, upgrade: UpgradeEdit | undefined): object {
	if (!upgrade || "cell" in anchor) return anchor;
	return { ...anchor, block: upgrade.block, quote: upgrade.quote, cell: upgrade.cell };
}

/**
 * The thread list after `edit`, with the outcomes of the server's YAML edit (`editComments`):
 * the same threads it reads back from the file it writes. `threads` is not changed.
 * @internal Exported for its tests until the app's sample server applies it.
 */
export function applyCommentEdit(
	threads: readonly CommentThread[],
	edit: CommentsEdit,
): ApplyCommentEditResult {
	if (edit.kind === "add-thread") {
		const added = readBack(edit.thread);
		return { kind: "ok", threads: added ? [...threads, added] : [...threads] };
	}
	const index = threads.findIndex((thread) => thread.id === edit.threadId);
	if (index === -1) return { kind: "thread-not-found" };
	const thread = threads[index];
	const anchor = withUpgrade(thread.anchor, edit.upgrade);
	let next: object;
	if (edit.kind === "set-resolved") {
		next = { ...thread, anchor, resolved: edit.resolved };
	} else if (edit.kind === "add-message") {
		// One more would fail the thread schema, and the reader would then skip the whole thread.
		if (thread.messages.length >= MAX_MESSAGES_PER_THREAD) return { kind: "thread-full" };
		next = { ...thread, anchor, messages: [...thread.messages, edit.message] };
	} else {
		const position = thread.messages.findIndex((message) => message.id === edit.messageId);
		if (position === -1) return { kind: "message-not-found" };
		const message = thread.messages[position];
		if (message.author === "agent") return { kind: "not-editable" };
		const messages = thread.messages.map((candidate, at) =>
			at === position ? { ...message, body: edit.body, editedAt: edit.editedAt } : candidate,
		);
		next = { ...thread, anchor, messages };
	}
	const written = readBack(next);
	return {
		kind: "ok",
		threads: threads.flatMap((candidate, at) => {
			if (at !== index) return [candidate];
			return written ? [written] : [];
		}),
	};
}
