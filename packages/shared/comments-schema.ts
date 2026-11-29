import { z } from "zod";
import { MAX_VALUE_TEXT } from "./cell-anchor";
import { cellAnchorSchema } from "./cell-anchor-schema";

/**
 * Comment threads as a document's frontmatter stores them, and the inputs that change them.
 * The server reads and writes them in YAML; the app's sample server keeps them as JSON.
 */

/** A cell's stored value is a quote like any other, so the two limits are one. */
export const MAX_ANCHOR_TEXT = MAX_VALUE_TEXT;
export const MAX_ANCHOR_HEADING = 300;
export const MAX_MESSAGE_BODY = 4000;
export const MAX_MESSAGES_PER_THREAD = 100;

export const COMMENT_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** Collapse runs of whitespace to one space, then trim. `@mdxserve/client/comments/anchor` repeats it. */
export function normalizeText(text: string): string {
	return text.replace(/\s+/g, " ").trim();
}

/**
 * The comparison key of a heading: its normalized text cut to the stored heading limit, as
 * `headingKey` in `@mdxserve/client/comments/anchor` makes it, so a heading longer than the
 * limit still matches.
 */
export function headingKey(text: string): string {
	return normalizeText(text).slice(0, MAX_ANCHOR_HEADING).trimEnd();
}

const idSchema = z.string().regex(COMMENT_ID_PATTERN);
const timestampSchema = z.iso.datetime({ offset: true });

export const commentAnchorSchema = z.object({
	/** Normalized text of the nearest heading, or null before the first heading. */
	heading: z.string().min(1).max(MAX_ANCHOR_HEADING).nullable(),
	/** The last 500 characters of the block's normalized rendered text. */
	block: z.string().min(1).max(MAX_ANCHOR_TEXT),
	/** The highlighted text, normalized. */
	quote: z.string().min(1).max(MAX_ANCHOR_TEXT),
	/**
	 * A table cell's anchor (`packages/shared/cell-anchor.ts`); `block` and `quote` then hold the
	 * cell's value as written. One this server does not understand is dropped from what it
	 * returns, never from the file, and the thread is shown by its text.
	 */
	cell: cellAnchorSchema.optional().catch(undefined),
});

const commentAuthorSchema = z.enum(["human", "agent"]);

const commentMessageSchema = z.object({
	id: idSchema,
	author: commentAuthorSchema,
	body: z.string().min(1).max(MAX_MESSAGE_BODY),
	createdAt: timestampSchema.optional(),
	editedAt: timestampSchema.optional(),
});

export const commentThreadSchema = z.object({
	id: idSchema,
	anchor: commentAnchorSchema,
	resolved: z.boolean().default(false),
	messages: z.array(commentMessageSchema).min(1).max(MAX_MESSAGES_PER_THREAD),
});

export const commentDiagnosticSchema = z.object({
	severity: z.literal("warning"),
	code: z.literal("frontmatter-comments"),
	message: z.string(),
	line: z.number().int().optional(),
	column: z.number().int().optional(),
});

/** An anchor as sent by a caller: limits are checked on the raw text, and it must not be blank. */
const nonBlank = (value: string) => normalizeText(value).length > 0;
export const commentAnchorInputSchema = z.object({
	heading: z
		.string()
		.max(MAX_ANCHOR_HEADING)
		.refine(nonBlank, "Heading must not be blank")
		.nullable(),
	block: z.string().min(1).max(MAX_ANCHOR_TEXT).refine(nonBlank, "Block must not be blank"),
	quote: z.string().min(1).max(MAX_ANCHOR_TEXT).refine(nonBlank, "Quote must not be blank"),
	cell: cellAnchorSchema.optional(),
});

/**
 * A text anchor turned into a cell anchor by a client that found the thread on a table cell:
 * the cell, and its value as written, which becomes `block` and `quote`.
 */
export const cellUpgradeInputSchema = z.object({
	cell: cellAnchorSchema,
	value: z.string().min(1).max(MAX_ANCHOR_TEXT).refine(nonBlank, "Value must not be blank"),
});

export const commentBodyInputSchema = z
	.string()
	.min(1)
	.max(MAX_MESSAGE_BODY)
	.refine(nonBlank, "Comment must not be blank");

export type CommentAnchor = z.infer<typeof commentAnchorSchema>;
export type CellUpgrade = z.infer<typeof cellUpgradeInputSchema>;
export type CommentAuthor = z.infer<typeof commentAuthorSchema>;
export type CommentMessage = z.infer<typeof commentMessageSchema>;
export type CommentThread = z.infer<typeof commentThreadSchema>;
export type CommentDiagnostic = z.infer<typeof commentDiagnosticSchema>;
