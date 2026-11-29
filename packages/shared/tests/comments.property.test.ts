import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import {
	addThreadEdit,
	applyCommentEdit,
	editMessageEdit,
	replyEdit,
	resolveEdit,
	type EditContext,
	type PreparedEdit,
} from "../comments";
import { COMMENT_ID_PATTERN, commentThreadSchema, type CommentThread } from "../comments-schema";

const idArb = fc.constantFrom("a", "b", "c", "d", "e");
const textArb = fc.string({ minLength: 1, maxLength: 30 }).filter((text) => text.trim() !== "");

const threadArb: fc.Arbitrary<CommentThread> = fc.record({
	id: idArb,
	anchor: fc.record({ heading: fc.option(textArb, { nil: null }), block: textArb, quote: textArb }),
	resolved: fc.boolean(),
	messages: fc.uniqueArray(
		fc.record({
			id: idArb,
			author: fc.constantFrom("human" as const, "agent" as const),
			body: textArb,
		}),
		{ minLength: 1, maxLength: 4, selector: (message) => message.id },
	),
});

const threadsArb = fc.uniqueArray(threadArb, { maxLength: 4, selector: (thread) => thread.id });

const stepArb = fc.oneof(
	fc.record({ kind: fc.constant("thread" as const), body: textArb, quote: textArb }),
	fc.record({ kind: fc.constant("reply" as const), threadId: idArb, body: textArb }),
	fc.record({
		kind: fc.constant("edit" as const),
		threadId: idArb,
		messageId: idArb,
		body: textArb,
	}),
	fc.record({ kind: fc.constant("resolve" as const), threadId: idArb, resolved: fc.boolean() }),
);

/**
 * Repeatable ids from a small range, so clashes happen and are drawn again as the server's are;
 * after a few tries it falls back to a fresh counter, so a long run of adds cannot exhaust it.
 */
function seededContext(seed: number): EditContext {
	let state = seed;
	let fresh = 0;
	return {
		newId(taken) {
			for (let attempt = 0; attempt < 8; attempt++) {
				state = (state * 1103515245 + 12345) % 2147483648;
				const id = `n${state % 7}`;
				if (!taken.has(id)) return id;
			}
			for (;;) {
				fresh += 1;
				if (!taken.has(`f${fresh}`)) return `f${fresh}`;
			}
		},
		now: () => "2026-11-29T12:00:00.000Z",
	};
}

type Step = typeof stepArb extends fc.Arbitrary<infer Value> ? Value : never;

function prepare(step: Step, context: EditContext): PreparedEdit {
	switch (step.kind) {
		case "thread":
			return addThreadEdit(
				{ anchor: { heading: null, block: step.quote, quote: step.quote }, body: step.body },
				context,
			);
		case "reply":
			return replyEdit(step, context);
		case "edit":
			return editMessageEdit(step, context);
		default:
			return resolveEdit(step);
	}
}

describe("applyCommentEdit properties", () => {
	it("never changes its input, and leaves every other thread as it was", () => {
		fc.assert(
			fc.property(threadsArb, stepArb, fc.nat(), (threads, step, seed) => {
				const before = structuredClone(threads);
				const prepared = prepare(step, seededContext(seed));
				if (prepared.kind !== "ok") return;
				const result = applyCommentEdit(threads, prepared.edit(threads));
				expect(threads).toEqual(before);
				if (result.kind !== "ok") return;
				const touched = step.kind === "thread" ? undefined : step.threadId;
				for (const thread of threads)
					if (thread.id !== touched)
						expect(result.threads.find((candidate) => candidate.id === thread.id)).toBe(thread);
			}),
		);
	});

	it("keeps every list valid: thread ids unique, message ids unique, each thread in the schema", () => {
		fc.assert(
			fc.property(
				threadsArb,
				fc.array(stepArb, { maxLength: 10 }),
				fc.nat(),
				(start, steps, seed) => {
					const context = seededContext(seed);
					let threads: CommentThread[] = start;
					for (const step of steps) {
						const prepared = prepare(step, context);
						if (prepared.kind !== "ok") continue;
						const result = applyCommentEdit(threads, prepared.edit(threads));
						if (result.kind === "ok") threads = result.threads;
					}
					const ids = threads.map((thread) => thread.id);
					expect(new Set(ids).size).toBe(ids.length);
					for (const thread of threads) {
						expect(commentThreadSchema.parse(thread)).toEqual(thread);
						expect(thread.id).toMatch(COMMENT_ID_PATTERN);
						const messageIds = thread.messages.map((message) => message.id);
						expect(new Set(messageIds).size).toBe(messageIds.length);
					}
				},
			),
		);
	});

	it("an add grows the list by one and a refused edit names why", () => {
		fc.assert(
			fc.property(threadsArb, stepArb, fc.nat(), (threads, step, seed) => {
				const prepared = prepare(step, seededContext(seed));
				if (prepared.kind !== "ok") return;
				const result = applyCommentEdit(threads, prepared.edit(threads));
				const thread =
					step.kind === "thread"
						? undefined
						: threads.find((candidate) => candidate.id === step.threadId);
				if (step.kind === "thread") {
					expect(result.kind === "ok" && result.threads.length).toBe(threads.length + 1);
				} else if (!thread) {
					expect(result).toEqual({ kind: "thread-not-found" });
				} else if (step.kind === "edit") {
					const message = thread.messages.find((candidate) => candidate.id === step.messageId);
					const expected = !message
						? "message-not-found"
						: message.author === "agent"
							? "not-editable"
							: "ok";
					expect(result.kind).toBe(expected);
				} else {
					expect(result.kind).toBe("ok");
				}
			}),
		);
	});
});
