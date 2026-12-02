import { z } from "zod";
import { procedure } from "../api/trpc.js";
import { TrashService } from "./service.js";

const moveDocsToTrashInput = z.object({
	paths: z.array(z.string().min(1)).min(1).max(500),
});

/** @internal Exported for its tests. */
export const moveDocsToTrashResultSchema = z.object({
	deleted: z.array(z.string()),
	failed: z.array(z.object({ path: z.string(), error: z.string() })),
});

const moveDocsToTrash = procedure(
	"Moves the given doc files (never directories) to the OS Trash, so they are recoverable. Used by the folder view's multi-select Trash action; returns which paths were trashed and which failed, with a reason each.",
)
	.input(moveDocsToTrashInput)
	.output(moveDocsToTrashResultSchema)
	.mutation(async ({ ctx, input }) => {
		const { trashed, failed } = await new TrashService(ctx.rootInfos).moveToTrash(input.paths);
		// `deleted` is the name the wire has always used for the paths moved to the Trash.
		return { deleted: trashed, failed };
	});

export const trashController = { moveDocsToTrash };
