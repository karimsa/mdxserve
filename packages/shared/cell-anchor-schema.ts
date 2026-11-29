import { z } from "zod";
import {
	CELL_ANCHOR_VERSION,
	MAX_COLUMN_TEXT,
	MAX_CONTEXT,
	MAX_CONTEXT_TEXT,
	MAX_ROW_ID,
	MAX_TABLE_ID,
	type CellAnchor,
} from "./cell-anchor";

/**
 * A comment anchor's `cell` key: where on a table the comment is (`cell-anchor.ts`). Kept
 * apart from the resolver so a client that runs the resolver does not bundle zod for it.
 */
export const cellAnchorSchema = z.object({
	version: z.literal(CELL_ANCHOR_VERSION),
	table: z.string().min(1).max(MAX_TABLE_ID),
	column: z.object({
		key: z.string().min(1).max(MAX_COLUMN_TEXT).optional(),
		label: z.string().max(MAX_COLUMN_TEXT),
		index: z.number().int().min(0).max(9999),
	}),
	row: z
		.object({
			id: z.string().max(MAX_ROW_ID),
			occurrence: z.number().int().min(1).max(1_000_000).default(1),
			index: z.number().int().min(0).max(1_000_000),
		})
		.optional(),
	context: z
		.array(
			z.object({
				column: z.string().min(1).max(MAX_CONTEXT_TEXT),
				value: z.string().max(MAX_CONTEXT_TEXT).optional(),
			}),
		)
		.max(MAX_CONTEXT)
		.default([]),
}) satisfies z.ZodType<CellAnchor, unknown>;
