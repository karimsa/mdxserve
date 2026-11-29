import { randomBytes } from "node:crypto";
import type { CellAnchor } from "@mdxserve/shared/cell-anchor";
import type { DocsService } from "../docs/service.js";
import { normalizeText } from "./anchor.js";
import {
	editComments,
	parseComments,
	parseCommentsYaml,
	type CommentsEdit,
} from "./frontmatter.js";
import {
	MAX_ANCHOR_HEADING,
	MAX_ANCHOR_TEXT,
	MAX_MESSAGE_BODY,
	type CellUpgrade,
	type CommentAnchor,
	type CommentDiagnostic,
	type CommentThread,
	commentAnchorSchema,
} from "./schema.js";

type CommentsFailure =
	| { kind: "not-found"; message: string }
	| { kind: "invalid-frontmatter"; message: string }
	| { kind: "too-large" }
	| { kind: "busy" };

export type ThreadFailure =
	| CommentsFailure
	| { kind: "thread-not-found" }
	| { kind: "thread-full" }
	| { kind: "message-not-found" }
	| { kind: "not-editable" }
	| { kind: "invalid-input"; message: string };

export type ListCommentsResult =
	| { kind: "ok"; threads: CommentThread[]; diagnostics: CommentDiagnostic[] }
	| { kind: "not-found"; message: string };

export type AddThreadResult =
	{ kind: "ok"; threads: CommentThread[]; threadId: string } | ThreadFailure;

export type WriteCommentsResult = { kind: "ok"; threads: CommentThread[] } | ThreadFailure;

type Abort = Exclude<ThreadFailure, { kind: "not-found" | "too-large" | "busy" | "invalid-input" }>;

function generateId(taken: ReadonlySet<string>): string {
	for (;;) {
		const id = randomBytes(6).toString("base64url");
		if (!taken.has(id)) return id;
	}
}

/** The failure for a message body that is blank or too long, else undefined. */
function invalidBody(body: string): { kind: "invalid-input"; message: string } | undefined {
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

/** The value a cell anchor was written on, as `block` and `quote`; undefined when it is blank. */
function valueTexts(value: string): { block: string; quote: string } | undefined {
	const normalized = normalizeText(value);
	if (normalized === "") return undefined;
	return {
		block: takeLast(normalized, MAX_ANCHOR_TEXT),
		quote: takeFirst(normalized, MAX_ANCHOR_TEXT),
	};
}

/** The upgrade as `editComments` writes it, or the failure for a blank value. */
function upgradeEdit(
	upgrade: CellUpgrade | undefined,
):
	| { ok: true; edit?: { cell: Record<string, unknown>; block: string; quote: string } }
	| { ok: false } {
	if (!upgrade) return { ok: true };
	const texts = valueTexts(upgrade.value);
	if (!texts) return { ok: false };
	return { ok: true, edit: { cell: storedCell(upgrade.cell), ...texts } };
}

const BLANK_UPGRADE = {
	kind: "invalid-input",
	message: "A table cell's value cannot be empty",
} as const;

/**
 * Comment threads stored in a doc's frontmatter. Stateless: the per-file save
 * lock lives in `DocsService`, which does the actual file work.
 */
export class CommentsService {
	constructor(private readonly docs: DocsService) {}

	async list(path: string, publicOnly: boolean): Promise<ListCommentsResult> {
		const read = await this.docs.readSource(path, publicOnly);
		if (read.kind === "not-found") return read;
		if (read.kind === "too-large") return { kind: "ok", threads: [], diagnostics: [] };
		const { threads, diagnostics } = parseComments(read.source.text);
		return { kind: "ok", threads, diagnostics };
	}

	/**
	 * Starts a thread. With `anchor.cell` the thread is on a table cell; whether that cell
	 * exists is not checked (text is not either: the document may change before the write).
	 */
	async addThread(input: {
		path: string;
		anchor: { heading: string | null; block: string; quote: string; cell?: CellAnchor };
		body: string;
	}): Promise<AddThreadResult> {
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
		const stored = cell === undefined ? anchor : { ...anchor, cell };
		const checked = commentAnchorSchema.safeParse(stored);
		if (!checked.success || (cell !== undefined && checked.data.cell === undefined))
			return { kind: "invalid-input", message: "The comment anchor is not valid" };
		let threadId = "";
		const written = await this.write(input.path, (yaml) => {
			const taken = new Set(parseCommentsYaml(yaml ?? "").threads.map((thread) => thread.id));
			threadId = generateId(taken);
			return {
				kind: "add-thread",
				thread: {
					id: threadId,
					anchor: stored,
					resolved: false,
					messages: [
						{
							id: generateId(new Set()),
							author: "human",
							body: input.body,
							createdAt: new Date().toISOString(),
						},
					],
				},
			};
		});
		return written.kind === "ok" ? { ...written, threadId } : written;
	}

	/**
	 * `upgrade`, here and on `editMessage` and `setResolved`, gives a thread with a text anchor
	 * the cell anchor a client found it on, in the same write; a thread that already has a
	 * `cell` (even one this server cannot read) keeps it.
	 */
	async addReply(input: {
		path: string;
		threadId: string;
		body: string;
		upgrade?: CellUpgrade;
	}): Promise<WriteCommentsResult> {
		const invalid = invalidBody(input.body);
		if (invalid) return invalid;
		const upgrade = upgradeEdit(input.upgrade);
		if (!upgrade.ok) return BLANK_UPGRADE;
		return this.write(input.path, (yaml) => {
			const thread = parseCommentsYaml(yaml ?? "").threads.find(
				(candidate) => candidate.id === input.threadId,
			);
			const taken = new Set(thread?.messages.map((message) => message.id));
			return {
				kind: "add-message",
				threadId: input.threadId,
				message: {
					id: generateId(taken),
					author: "human",
					body: input.body,
					createdAt: new Date().toISOString(),
				},
				upgrade: upgrade.edit,
			};
		});
	}

	async editMessage(input: {
		path: string;
		threadId: string;
		messageId: string;
		body: string;
		upgrade?: CellUpgrade;
	}): Promise<WriteCommentsResult> {
		const invalid = invalidBody(input.body);
		if (invalid) return invalid;
		const upgrade = upgradeEdit(input.upgrade);
		if (!upgrade.ok) return BLANK_UPGRADE;
		return this.write(input.path, () => ({
			kind: "edit-message",
			threadId: input.threadId,
			messageId: input.messageId,
			body: input.body,
			editedAt: new Date().toISOString(),
			upgrade: upgrade.edit,
		}));
	}

	async setResolved(input: {
		path: string;
		threadId: string;
		resolved: boolean;
		upgrade?: CellUpgrade;
	}): Promise<WriteCommentsResult> {
		const upgrade = upgradeEdit(input.upgrade);
		if (!upgrade.ok) return BLANK_UPGRADE;
		return this.write(input.path, () => ({
			kind: "set-resolved",
			threadId: input.threadId,
			resolved: input.resolved,
			upgrade: upgrade.edit,
		}));
	}

	private async write(
		path: string,
		makeEdit: (yaml: string | undefined) => CommentsEdit,
	): Promise<WriteCommentsResult> {
		const result = await this.docs.updateFrontmatter<Abort>({
			path,
			update: (yaml) => {
				const edited = editComments(yaml, makeEdit(yaml));
				if (edited.kind === "ok") return { kind: "write", yaml: edited.yaml };
				return { kind: "abort", value: edited };
			},
		});
		switch (result.kind) {
			case "ok":
				return { kind: "ok", threads: parseComments(result.source).threads };
			case "aborted":
				return result.value;
			case "not-found":
			case "too-large":
			case "busy":
				return result;
			default: {
				const exhaustive: never = result;
				throw new Error(`Unhandled updateFrontmatter result: ${JSON.stringify(exhaustive)}`);
			}
		}
	}
}
