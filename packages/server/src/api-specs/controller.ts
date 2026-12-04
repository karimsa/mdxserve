import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { procedure } from "../api/trpc.js";
import { apiExplorerResultSchema } from "./model.js";

const getApiExplorerInput = z.object({
	/** The document, as `getDocument` takes it. */
	path: z.string().min(1).max(4096),
	/** The `id` of an `ApiExplorer` block in it. Never a spec's path (S24). */
	id: z.string().min(1).max(1024),
});

const getApiExplorer = procedure(
	"Returns what one ApiExplorer block of a document shows: its spec read into a format-neutral model of operations and shapes, and, when the block has a before spec, that model too with the differences between the two and a compatibility verdict per operation. Takes the document and the block's id, never a file: the server reads only the files the block names, inside the document's root and under the rules getAsset applies. A spec that cannot be shown is the result kind spec-unavailable; a before spec that cannot be read gives before: null. A document the caller may not read is the same error getDocument gives. Used by the ApiExplorer block when it is shown.",
)
	.input(getApiExplorerInput)
	.output(apiExplorerResultSchema)
	.query(async ({ ctx, input }) => {
		const result = await ctx.apiSpecs.explore(
			input.path,
			input.id,
			ctx.permissions === "restricted",
		);
		switch (result.kind) {
			case "ok":
			case "no-block":
			case "spec-unavailable":
				return result;
			case "not-found":
				throw new TRPCError({ code: "NOT_FOUND", message: result.message });
			case "too-large":
				throw new TRPCError({ code: "PAYLOAD_TOO_LARGE", message: "File too large to parse" });
			default: {
				const exhaustiveResult: never = result;
				throw new Error(`Unhandled explore result: ${JSON.stringify(exhaustiveResult)}`);
			}
		}
	});

export const apiSpecsController = { getApiExplorer };
