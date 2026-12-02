import { randomBytes } from "node:crypto";
import type { CellAnchor } from "@mdxserve/shared/cell-anchor";
import {
	addThreadEdit,
	editMessageEdit,
	replyEdit,
	resolveEdit,
	type CommentsEdit,
	type EditContext,
	type PreparedEdit,
} from "@mdxserve/shared/comments";
import type { DocsService } from "../docs/service.js";
import { editComments, parseComments, parseCommentsYaml } from "./frontmatter.js";
import type { CellUpgrade, CommentDiagnostic, CommentThread } from "./schema.js";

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

/** The server's ids: 6 random bytes in base64url, drawn again on a clash; its clock. */
const SERVER_EDITS: EditContext = {
	newId(taken) {
		for (;;) {
			const id = randomBytes(6).toString("base64url");
			if (!taken.has(id)) return id;
		}
	},
	now: () => new Date().toISOString(),
};

/**
 * Comment threads stored in a doc's frontmatter. Stateless: the per-file save
 * lock lives in `DocsService`, which does the actual file work.
 */
export class CommentsService {
	constructor(private readonly docs: DocsService) {}

	async list(path: string, restrictedPaths: boolean): Promise<ListCommentsResult> {
		const read = await this.docs.readSource(path, restrictedPaths);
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
		const prepared = addThreadEdit(input, SERVER_EDITS);
		if (prepared.kind !== "ok") return prepared;
		let threadId = "";
		const written = await this.write(input.path, {
			kind: "ok",
			edit: (threads) => {
				const edit = prepared.edit(threads);
				threadId = edit.thread.id;
				return edit;
			},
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
		return this.write(input.path, replyEdit(input, SERVER_EDITS));
	}

	async editMessage(input: {
		path: string;
		threadId: string;
		messageId: string;
		body: string;
		upgrade?: CellUpgrade;
	}): Promise<WriteCommentsResult> {
		return this.write(input.path, editMessageEdit(input, SERVER_EDITS));
	}

	async setResolved(input: {
		path: string;
		threadId: string;
		resolved: boolean;
		upgrade?: CellUpgrade;
	}): Promise<WriteCommentsResult> {
		return this.write(input.path, resolveEdit(input));
	}

	/** Makes `prepared`'s edit against the threads in the file, under the file's save lock. */
	private async write(path: string, prepared: PreparedEdit): Promise<WriteCommentsResult> {
		if (prepared.kind !== "ok") return prepared;
		const result = await this.docs.updateFrontmatter<Abort>({
			path,
			update: (yaml) => {
				const edit: CommentsEdit = prepared.edit(parseCommentsYaml(yaml ?? "").threads);
				const edited = editComments(yaml, edit);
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
