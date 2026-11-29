import { describe, expect, it } from "vitest";
import type { CellAnchor } from "../cell-anchor";
import {
	addThreadEdit,
	applyCommentEdit,
	editMessageEdit,
	replyEdit,
	resolveEdit,
	type CommentsEdit,
	type EditContext,
	type PreparedEdit,
} from "../comments";
import { MAX_MESSAGES_PER_THREAD, type CommentThread } from "../comments-schema";

const NOW = "2026-11-29T12:00:00.000Z";

/** Ids `id1`, `id2`, … skipping any already taken. */
function counterContext(): EditContext {
	let next = 0;
	return {
		newId(taken) {
			for (;;) {
				next += 1;
				const id = `id${next}`;
				if (!taken.has(id)) return id;
			}
		},
		now: () => NOW,
	};
}

function made(prepared: PreparedEdit, threads: readonly CommentThread[]): CommentsEdit {
	if (prepared.kind !== "ok") throw new Error(prepared.message);
	return prepared.edit(threads);
}

const cell: CellAnchor = {
	version: 1,
	table: "scores",
	column: { label: "  Score ", index: 1 },
	row: { id: " Ada ", occurrence: 1, index: 0 },
	context: [
		{ column: " ", value: "x" },
		{ column: "Name", value: " Ada  Lovelace " },
	],
};

const threads: CommentThread[] = [
	{
		id: "t1",
		anchor: { heading: "Intro", block: "Some text", quote: "text" },
		resolved: false,
		messages: [
			{ id: "m1", author: "human", body: "First" },
			{ id: "m2", author: "agent", body: "From an agent" },
		],
	},
	{
		id: "t2",
		anchor: { heading: null, block: "Before", quote: "Before" },
		resolved: true,
		messages: [{ id: "m1", author: "human", body: "Second" }],
	},
];

describe("addThreadEdit", () => {
	it("normalizes the anchor and draws a thread id not in use", () => {
		const edit = made(
			addThreadEdit(
				{ anchor: { heading: "  Intro\n", block: " a\n b ", quote: " b " }, body: "Hi" },
				counterContext(),
			),
			[{ ...threads[0], id: "id1" }],
		);
		expect(edit).toEqual({
			kind: "add-thread",
			thread: {
				id: "id2",
				anchor: { heading: "Intro", block: "a b", quote: "b" },
				resolved: false,
				messages: [{ id: "id3", author: "human", body: "Hi", createdAt: NOW }],
			},
		});
	});

	it("stores a cell anchor normalized, without occurrence 1 or blank context", () => {
		const edit = made(
			addThreadEdit(
				{ anchor: { heading: null, block: "9", quote: "9", cell }, body: "Hi" },
				counterContext(),
			),
			[],
		);
		if (edit.kind !== "add-thread") throw new Error(edit.kind);
		expect(edit.thread.anchor.cell).toEqual({
			version: 1,
			table: "scores",
			column: { label: "Score", index: 1 },
			row: { id: "Ada", index: 0 },
			context: [{ column: "Name", value: "Ada Lovelace" }],
		});
	});

	it("refuses a blank body, a blank anchor and a blank heading", () => {
		const context = counterContext();
		const anchor = { heading: null, block: "b", quote: "q" };
		expect(addThreadEdit({ anchor, body: "  " }, context)).toEqual({
			kind: "invalid-input",
			message: "A comment cannot be empty",
		});
		expect(addThreadEdit({ anchor, body: "x".repeat(4001) }, context)).toEqual({
			kind: "invalid-input",
			message: "A comment cannot exceed 4000 characters",
		});
		expect(addThreadEdit({ anchor: { ...anchor, quote: " \n" }, body: "x" }, context)).toEqual({
			kind: "invalid-input",
			message: "A comment must be anchored to some text",
		});
		expect(addThreadEdit({ anchor: { ...anchor, heading: "  " }, body: "x" }, context)).toEqual({
			kind: "invalid-input",
			message: "A heading anchor must be 1 to 300 characters",
		});
	});

	it("keeps the last 500 characters of the block and the first 500 of the quote", () => {
		const long = "a".repeat(300) + "b".repeat(300);
		const edit = made(
			addThreadEdit(
				{ anchor: { heading: null, block: long, quote: long }, body: "x" },
				counterContext(),
			),
			[],
		);
		if (edit.kind !== "add-thread") throw new Error(edit.kind);
		expect(edit.thread.anchor.block).toBe(long.slice(100));
		expect(edit.thread.anchor.quote).toBe(long.slice(0, 500));
	});
});

describe("reply, edit and resolve builders", () => {
	it("draws a reply id not in use in its thread", () => {
		const edit = made(replyEdit({ threadId: "t1", body: "Re" }, counterContext()), threads);
		expect(edit).toEqual({
			kind: "add-message",
			threadId: "t1",
			message: { id: "id1", author: "human", body: "Re", createdAt: NOW },
			upgrade: undefined,
		});
	});

	it("refuses a blank upgrade value", () => {
		const upgrade = { cell, value: " \n " };
		const blank = { kind: "invalid-input", message: "A table cell's value cannot be empty" };
		expect(replyEdit({ threadId: "t1", body: "x", upgrade }, counterContext())).toEqual(blank);
		expect(
			editMessageEdit({ threadId: "t1", messageId: "m1", body: "x", upgrade }, counterContext()),
		).toEqual(blank);
		expect(resolveEdit({ threadId: "t1", resolved: true, upgrade })).toEqual(blank);
	});

	it("stamps an edit with the time", () => {
		const edit = made(
			editMessageEdit({ threadId: "t1", messageId: "m1", body: "New" }, counterContext()),
			threads,
		);
		expect(edit).toMatchObject({ kind: "edit-message", editedAt: NOW, body: "New" });
	});
});

describe("applyCommentEdit", () => {
	it("adds a thread at the end", () => {
		const edit = made(
			addThreadEdit(
				{ anchor: { heading: null, block: "b", quote: "q" }, body: "Hi" },
				counterContext(),
			),
			threads,
		);
		const result = applyCommentEdit(threads, edit);
		if (result.kind !== "ok") throw new Error(result.kind);
		expect(result.threads.map((thread) => thread.id)).toEqual(["t1", "t2", "id1"]);
		expect(threads).toHaveLength(2);
	});

	it("appends a reply", () => {
		const result = applyCommentEdit(
			threads,
			made(replyEdit({ threadId: "t2", body: "Re" }, counterContext()), threads),
		);
		if (result.kind !== "ok") throw new Error(result.kind);
		expect(result.threads[1].messages.map((message) => message.body)).toEqual(["Second", "Re"]);
		expect(result.threads[0]).toBe(threads[0]);
	});

	it("edits a human message and stamps it", () => {
		const result = applyCommentEdit(
			threads,
			made(
				editMessageEdit({ threadId: "t1", messageId: "m1", body: "Changed" }, counterContext()),
				threads,
			),
		);
		if (result.kind !== "ok") throw new Error(result.kind);
		expect(result.threads[0].messages[0]).toEqual({
			id: "m1",
			author: "human",
			body: "Changed",
			editedAt: NOW,
		});
	});

	it("resolves and reopens", () => {
		const resolved = applyCommentEdit(
			threads,
			made(resolveEdit({ threadId: "t1", resolved: true }), threads),
		);
		if (resolved.kind !== "ok") throw new Error(resolved.kind);
		expect(resolved.threads[0].resolved).toBe(true);
		const reopened = applyCommentEdit(
			resolved.threads,
			made(resolveEdit({ threadId: "t1", resolved: false }), resolved.threads),
		);
		if (reopened.kind !== "ok") throw new Error(reopened.kind);
		expect(reopened.threads[0].resolved).toBe(false);
	});

	it("gives a text thread the upgrade's cell anchor, and keeps a cell thread's", () => {
		const upgrade = { cell, value: " 9 " };
		const once = applyCommentEdit(
			threads,
			made(resolveEdit({ threadId: "t1", resolved: true, upgrade }), threads),
		);
		if (once.kind !== "ok") throw new Error(once.kind);
		expect(once.threads[0].anchor).toEqual({
			heading: "Intro",
			block: "9",
			quote: "9",
			cell: {
				version: 1,
				table: "scores",
				column: { label: "Score", index: 1 },
				row: { id: "Ada", occurrence: 1, index: 0 },
				context: [{ column: "Name", value: "Ada Lovelace" }],
			},
		});
		const other = { cell: { ...cell, table: "other" }, value: "7" };
		const twice = applyCommentEdit(
			once.threads,
			made(resolveEdit({ threadId: "t1", resolved: false, upgrade: other }), once.threads),
		);
		if (twice.kind !== "ok") throw new Error(twice.kind);
		expect(twice.threads[0].anchor).toEqual(once.threads[0].anchor);
	});

	it("says thread-not-found for an unknown thread", () => {
		const context = counterContext();
		for (const prepared of [
			replyEdit({ threadId: "nope", body: "x" }, context),
			editMessageEdit({ threadId: "nope", messageId: "m1", body: "x" }, context),
			resolveEdit({ threadId: "nope", resolved: true }),
		])
			expect(applyCommentEdit(threads, made(prepared, threads))).toEqual({
				kind: "thread-not-found",
			});
	});

	it("says message-not-found for an unknown message", () => {
		const edit = made(
			editMessageEdit({ threadId: "t1", messageId: "zz", body: "x" }, counterContext()),
			threads,
		);
		expect(applyCommentEdit(threads, edit)).toEqual({ kind: "message-not-found" });
	});

	it("says not-editable for an agent's message", () => {
		const edit = made(
			editMessageEdit({ threadId: "t1", messageId: "m2", body: "x" }, counterContext()),
			threads,
		);
		expect(applyCommentEdit(threads, edit)).toEqual({ kind: "not-editable" });
	});

	it("says thread-full at the message limit", () => {
		const full: CommentThread[] = [
			{
				...threads[1],
				messages: Array.from({ length: MAX_MESSAGES_PER_THREAD }, (_, index) => ({
					id: `m${index}`,
					author: "human" as const,
					body: "x",
				})),
			},
		];
		const edit = made(replyEdit({ threadId: "t2", body: "One more" }, counterContext()), full);
		expect(applyCommentEdit(full, edit)).toEqual({ kind: "thread-full" });
	});
});
