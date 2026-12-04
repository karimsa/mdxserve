import type { RouterOutputs } from "@mdxserve/client/local-api";
import type { DocumentTree } from "@mdxserve/client/document/tree-types";
import { plainText } from "@mdxserve/client/document/plain-text";
import { CELL_ANCHOR_VERSION, type CellAnchor } from "@mdxserve/shared/cell-anchor";
import {
	addThreadEdit,
	applyCommentEdit,
	editMessageEdit,
	replyEdit,
	resolveEdit,
	type CommentsEdit,
	type EditContext,
	type PreparedEdit,
} from "@mdxserve/shared/comments";
import type { CellUpgrade, CommentThread } from "@mdxserve/shared/comments-schema";
import type { ServerInfo } from "@mdxserve/shared/server-info";
import type { ListItemNode } from "@mdxserve/ui/document/environment";
import { taskBoxes, taskPlaces } from "../document/tasks";
import type { SampleData, SampleRoot } from "./data";
import { SAMPLE_SERVER_ID, SAMPLE_SERVER_NAME } from "./identity";
import type { DocumentOverlay, Overlay, SampleOverlay, Tick } from "./overlay";
import { SampleSearch } from "./search";

type NotFound = { kind: "not-found"; message: string };
type Found<Value> = { kind: "ok"; value: Value } | NotFound;

const NOT_FOUND: NotFound = { kind: "not-found", message: "Not found" };

type CommentWriteFailure =
	| NotFound
	| { kind: "thread-not-found" }
	| { kind: "thread-full" }
	| { kind: "message-not-found" }
	| { kind: "not-editable" }
	| { kind: "invalid-input"; message: string };

export type CommentWrite<Value> = { kind: "ok"; value: Value } | CommentWriteFailure;

export type SaveNodeResult =
	| { kind: "ok"; value: RouterOutputs["saveDocNode"] }
	| NotFound
	| { kind: "conflict" }
	| { kind: "not-a-tick" };

const BASE64URL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/** The sample's ids (8 base64url characters, as `COMMENT_ID_PATTERN` takes) and its clock. */
const SAMPLE_EDITS: EditContext = {
	newId(taken) {
		for (;;) {
			let id = "";
			for (let index = 0; index < 8; index++)
				id += BASE64URL[Math.floor(Math.random() * BASE64URL.length)];
			if (!taken.has(id)) return id;
		}
	},
	now: () => new Date().toISOString(),
};

/** A path as the sample keys it: without a trailing separator. */
function keyOf(path: string): string {
	return path.length > 1 ? path.replace(/\/+$/, "") : path;
}

function jsonCopy<Value>(value: Value): Value {
	return JSON.parse(JSON.stringify(value)) as Value;
}

function placeKey(place: { ownerId: string; ordinal: number }): string {
	return `${place.ownerId}\0${place.ordinal}`;
}

/** Each task item of a tree, by its place: its owner and ordinal. */
function taskItems(tree: DocumentTree): Map<string, ListItemNode> {
	const places = taskPlaces(tree);
	const items = new Map<string, ListItemNode>();
	const visit = (node: unknown) => {
		if (Array.isArray(node)) {
			for (const child of node) visit(child);
			return;
		}
		if (node === null || typeof node !== "object") return;
		const record = node as Record<string, unknown>;
		if (record.type === "list" && Array.isArray(record.items)) {
			for (const item of record.items as ListItemNode[]) {
				const place = places.get(item);
				if (place) items.set(placeKey(place), item);
			}
		}
		for (const child of Object.values(record)) visit(child);
	};
	visit(tree.children);
	return items;
}

/** `markdown` with each tick of `owner` written into its box. */
function withTicks(markdown: string, owner: string, ticks: readonly Tick[]): string {
	const lines = markdown.split("\n");
	const boxes = taskBoxes(markdown);
	for (const tick of ticks) {
		const box = tick.ownerId === owner ? boxes[tick.ordinal] : undefined;
		if (!box) continue;
		const line = lines[box.line];
		lines[box.line] =
			`${line.slice(0, box.column)}${tick.checked ? "x" : " "}${line.slice(box.column + 1)}`;
	}
	return lines.join("\n");
}

/**
 * The one task box `next` changes in `current`, or undefined when the two differ in anything
 * else: the sample keeps ticks, never other edits.
 */
function changedBox(
	current: string,
	next: string,
): { ordinal: number; checked: boolean } | undefined {
	if (current.length !== next.length) return undefined;
	let at = -1;
	for (let index = 0; index < current.length; index++) {
		if (current[index] === next[index]) continue;
		if (at !== -1) return undefined;
		at = index;
	}
	if (at === -1 || !" xX".includes(next[at])) return undefined;
	const lineStarts = [0];
	for (let index = 0; index < current.length; index++)
		if (current[index] === "\n") lineStarts.push(index + 1);
	const ordinal = taskBoxes(current).findIndex((box) => lineStarts[box.line] + box.column === at);
	if (ordinal === -1) return undefined;
	const checked = next[at] !== " ";
	if (checked === (current[at] !== " ")) return undefined;
	return { ordinal, checked };
}

function documentOf(overlay: Overlay, path: string): DocumentOverlay {
	return overlay.documents[path] ?? { revision: 0, ticks: [] };
}

function withDocument(overlay: Overlay, path: string, document: DocumentOverlay): Overlay {
	return { ...overlay, documents: { ...overlay.documents, [path]: document } };
}

function threadsOnly(
	written: CommentWrite<{ threads: CommentThread[]; edit: CommentsEdit }>,
): CommentWrite<{ threads: CommentThread[] }> {
	return written.kind === "ok"
		? { kind: "ok", value: { threads: written.value.threads } }
		: written;
}

/**
 * The sample server's answers: what the generator recorded from the server's own procedures,
 * looked up by path, with the reader's changes (`SampleOverlay`) applied. Business rules for the
 * sample live here; `controller.ts` maps a result's `kind` to the failure the server would send.
 */
export class SampleServer {
	private readonly rootOf = new Map<string, SampleRoot>();
	private readonly search: SampleSearch;

	constructor(
		private readonly data: SampleData,
		private readonly overlay: SampleOverlay,
	) {
		for (const root of data.roots) {
			for (const path of Object.keys(root.listings)) this.rootOf.set(path, root);
			for (const path of Object.keys(root.documents)) this.rootOf.set(path, root);
		}
		this.search = new SampleSearch(data.roots.flatMap((root) => root.search));
	}

	info(): ServerInfo {
		const { manifest } = this.data;
		return {
			id: SAMPLE_SERVER_ID,
			name: SAMPLE_SERVER_NAME,
			version: manifest.serverVersion,
			permissions: "full",
			mermaidVersion: manifest.mermaidVersion,
			treeSchemaVersion: manifest.treeSchemaVersion,
			tailnetUrls: [],
			auth: "none",
			cellAnchors: CELL_ANCHOR_VERSION,
		};
	}

	private recorded(path: string) {
		const root = this.rootOf.get(path);
		const document = root?.documents[path];
		return root && document ? { root, document } : undefined;
	}

	/** A document that is here and not deleted, with what the reader changed in it. */
	private async present(path: string) {
		const key = keyOf(path);
		const recorded = this.recorded(key);
		const overlay = await this.overlay.read();
		if (!recorded || overlay.trashed.includes(key)) return undefined;
		return { key, ...recorded, changes: documentOf(overlay, key) };
	}

	/**
	 * An overlay written against another edition of the data, carried over to this one (6.4):
	 * threads kept (their anchors resolve as for an edited file), a tick kept only where the same
	 * item still is, a deletion kept only for a document that is still here, revisions from 0.
	 */
	reconcile(overlay: Overlay): Overlay {
		const documents: Overlay["documents"] = {};
		for (const [path, document] of Object.entries(overlay.documents)) {
			const recorded = this.recorded(path);
			if (!recorded) continue;
			const items = taskItems(recorded.document.document);
			const ticks = document.ticks.filter((tick) => {
				const item = items.get(placeKey(tick));
				return item !== undefined && plainText(item.children) === tick.label;
			});
			documents[path] = {
				revision: 0,
				ticks,
				...(document.threads === undefined ? {} : { threads: document.threads }),
			};
		}
		return {
			...overlay,
			documents,
			trashed: overlay.trashed.filter((path) => this.recorded(path) !== undefined),
		};
	}

	roots(): RouterOutputs["listRoots"] {
		return { roots: this.data.roots.map((root) => root.root) };
	}

	async listing(path: string): Promise<Found<RouterOutputs["getFolderListing"]>> {
		const key = keyOf(path);
		const listing = this.rootOf.get(key)?.listings[key];
		if (!listing) return NOT_FOUND;
		const gone = new Set((await this.overlay.read()).trashed);
		const entries = listing.entries.filter((entry) => !gone.has(`${key}/${entry.name}`));
		return { kind: "ok", value: { ...listing, entries } };
	}

	async document(path: string): Promise<Found<RouterOutputs["getDocument"]>> {
		const found = await this.present(path);
		if (!found) return NOT_FOUND;
		const value = jsonCopy(found.document);
		if (found.changes.ticks.length > 0) {
			const items = taskItems(value.document);
			for (const tick of found.changes.ticks) {
				const item = items.get(placeKey(tick));
				if (item) item.checked = tick.checked;
			}
		}
		value.version = `${found.document.version}.${found.changes.revision}`;
		return { kind: "ok", value };
	}

	/**
	 * What an `ApiExplorer` block shows, as recorded. A block the document does not hold is
	 * `no-block`, as the server answers it.
	 */
	async apiExplorer(path: string, id: string): Promise<Found<RouterOutputs["getApiExplorer"]>> {
		const found = await this.present(path);
		if (!found) return NOT_FOUND;
		return { kind: "ok", value: found.root.explorers[found.key]?.[id] ?? { kind: "no-block" } };
	}

	/** The source lines of a node that owns a task box: the only nodes the app asks for. */
	async nodeSource(path: string, id: string): Promise<Found<RouterOutputs["getNodeSource"]>> {
		const found = await this.present(path);
		const markdown = found?.root.sources[found.key]?.[id];
		if (!found || markdown === undefined) return NOT_FOUND;
		return {
			kind: "ok",
			value: {
				markdown: withTicks(markdown, id, found.changes.ticks),
				version: `${found.document.version}.${found.changes.revision}`,
			},
		};
	}

	/**
	 * Keeps a tick. The app sends a node's lines with one box changed (`setTaskInSource`); any
	 * other change is refused, and so is a version that is not the document's current one.
	 */
	saveNode(input: {
		path: string;
		id: string;
		version: string;
		markdown: string;
	}): Promise<SaveNodeResult> {
		const key = keyOf(input.path);
		return this.overlay.change((overlay): { next?: Overlay; answer: SaveNodeResult } => {
			const recorded = this.recorded(key);
			const source = recorded?.root.sources[key]?.[input.id];
			if (!recorded || overlay.trashed.includes(key) || source === undefined)
				return { answer: NOT_FOUND };
			const changes = documentOf(overlay, key);
			if (input.version !== `${recorded.document.version}.${changes.revision}`)
				return { answer: { kind: "conflict" } };
			const changed = changedBox(withTicks(source, input.id, changes.ticks), input.markdown);
			const item =
				changed &&
				taskItems(recorded.document.document).get(placeKey({ ownerId: input.id, ...changed }));
			if (!changed || !item) return { answer: { kind: "not-a-tick" } };
			const tick: Tick = {
				ownerId: input.id,
				ordinal: changed.ordinal,
				label: plainText(item.children),
				checked: changed.checked,
			};
			const revision = changes.revision + 1;
			const ticks = [...changes.ticks.filter((other) => placeKey(other) !== placeKey(tick)), tick];
			return {
				next: withDocument(overlay, key, { ...changes, revision, ticks }),
				answer: { kind: "ok", value: { version: `${recorded.document.version}.${revision}` } },
			};
		});
	}

	async comments(path: string): Promise<Found<RouterOutputs["getDocComments"]>> {
		const found = await this.present(path);
		const bundled = found?.root.comments[found.key];
		if (!found || !bundled) return NOT_FOUND;
		return {
			kind: "ok",
			value: {
				threads: found.changes.threads ?? bundled.threads,
				diagnostics: bundled.diagnostics,
			},
		};
	}

	/** One comment edit, made against the document's current threads, saved before it answers. */
	private writeComments(
		path: string,
		prepared: PreparedEdit,
	): Promise<CommentWrite<{ threads: CommentThread[]; edit: CommentsEdit }>> {
		if (prepared.kind !== "ok") return Promise.resolve(prepared);
		const key = keyOf(path);
		return this.overlay.change(
			(
				overlay,
			): {
				next?: Overlay;
				answer: CommentWrite<{ threads: CommentThread[]; edit: CommentsEdit }>;
			} => {
				const recorded = this.recorded(key);
				const bundled = recorded?.root.comments[key];
				if (!recorded || !bundled || overlay.trashed.includes(key)) return { answer: NOT_FOUND };
				const changes = documentOf(overlay, key);
				const threads = changes.threads ?? bundled.threads;
				const edit = prepared.edit(threads);
				const applied = applyCommentEdit(threads, edit);
				if (applied.kind !== "ok") return { answer: applied };
				return {
					next: withDocument(overlay, key, { ...changes, threads: applied.threads }),
					answer: { kind: "ok", value: { threads: applied.threads, edit } },
				};
			},
		);
	}

	async addThread(input: {
		path: string;
		anchor: { heading: string | null; block: string; quote: string; cell?: CellAnchor };
		body: string;
	}): Promise<CommentWrite<RouterOutputs["addCommentThread"]>> {
		const written = await this.writeComments(input.path, addThreadEdit(input, SAMPLE_EDITS));
		if (written.kind !== "ok") return written;
		const { threads, edit } = written.value;
		return {
			kind: "ok",
			value: { threads, threadId: edit.kind === "add-thread" ? edit.thread.id : "" },
		};
	}

	async addReply(input: {
		path: string;
		threadId: string;
		body: string;
		upgrade?: CellUpgrade;
	}): Promise<CommentWrite<RouterOutputs["addCommentReply"]>> {
		return threadsOnly(await this.writeComments(input.path, replyEdit(input, SAMPLE_EDITS)));
	}

	async editMessage(input: {
		path: string;
		threadId: string;
		messageId: string;
		body: string;
		upgrade?: CellUpgrade;
	}): Promise<CommentWrite<RouterOutputs["editComment"]>> {
		return threadsOnly(await this.writeComments(input.path, editMessageEdit(input, SAMPLE_EDITS)));
	}

	async setResolved(input: {
		path: string;
		threadId: string;
		resolved: boolean;
		upgrade?: CellUpgrade;
	}): Promise<CommentWrite<RouterOutputs["setCommentThreadResolved"]>> {
		return threadsOnly(await this.writeComments(input.path, resolveEdit(input)));
	}

	/** Deletes documents from the sample (Reset brings them back); a folder is never deleted. */
	trash(paths: readonly string[]): Promise<RouterOutputs["moveDocsToTrash"]> {
		return this.overlay.change((overlay) => {
			const trashed = new Set(overlay.trashed);
			const deleted: string[] = [];
			const failed: { path: string; error: string }[] = [];
			for (const path of paths) {
				const key = keyOf(path);
				if (this.recorded(key) && !trashed.has(key)) {
					trashed.add(key);
					deleted.push(path);
				} else {
					// The server's wording, which `src/library/trash.ts` reads.
					failed.push({ path, error: "Not found" });
				}
			}
			return {
				next: deleted.length === 0 ? undefined : { ...overlay, trashed: [...trashed] },
				answer: { deleted, failed },
			};
		});
	}

	async searchDocs(query: string): Promise<RouterOutputs["searchDocs"]> {
		const gone = new Set((await this.overlay.read()).trashed);
		return { results: this.search.search(query, (path) => gone.has(path)) };
	}

	/** Undo every change the reader made. */
	reset(): Promise<void> {
		return this.overlay.reset();
	}

	/** Delete the reader's changes from the phone, as the sample is removed. */
	forget(): Promise<void> {
		return this.overlay.remove();
	}
}
