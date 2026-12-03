import path from "node:path";
import { z } from "zod";
import { cliProcedure } from "../api/trpc.js";
import { OpenRequestService, type DeviceConnections } from "./service.js";

const absolutePath = z
	.string()
	.min(1)
	.max(4096)
	.refine((value) => path.isAbsolute(value), { message: "must be an absolute path" });

/** S11: only the exact 16-character id of a paired device. */
const pairedDeviceIdSchema = z.string().regex(/^[A-Za-z0-9_-]{16}$/);

const deviceSchema = z.object({ id: z.string(), label: z.string() });

/** Every outcome of an open request, refusals included, so the CLI can word each one. */
const openDocumentOutputSchema = z.discriminatedUnion("kind", [
	z.object({
		kind: z.literal("delivered"),
		result: z.enum(["opened", "asked"]),
		label: z.string(),
	}),
	z.object({ kind: z.literal("not-in-root"), path: z.string() }),
	z.object({ kind: z.literal("not-a-document"), path: z.string() }),
	z.object({ kind: z.literal("hidden"), path: z.string() }),
	z.object({ kind: z.literal("no-device") }),
	z.object({ kind: z.literal("unknown-device"), deviceId: z.string() }),
	z.object({ kind: z.literal("several-devices"), devices: z.array(deviceSchema) }),
	z.object({ kind: z.literal("too-old"), label: z.string() }),
	z.object({ kind: z.literal("no-answer"), label: z.string() }),
	z.object({
		kind: z.literal("not-connected"),
		label: z.string(),
		/** Present when the device is a browser on this computer: where the CLI opens it (S17). */
		thisComputer: z
			.object({
				url: z.string(),
				browser: z.enum(["chrome", "safari", "edge", "firefox"]).optional(),
			})
			.optional(),
	}),
]);

/** No live update socket (a test's context): no device is connected. */
const NO_CONNECTIONS: DeviceConnections = {
	presence: () => "none",
	sendOpenRequest: async () => "no-answer",
};

/**
 * The URL of a document's page at `origin`: the route is the document's absolute path, each
 * segment percent-encoded. It carries no token: the browser's own cookie for that origin does.
 */
function documentUrl(origin: string, absPath: string): string {
	const route = absPath.split("/").map(encodeURIComponent).join("/");
	return `${origin}${route}`;
}

const openDocument = cliProcedure(
	"Asks one paired device to show a document (an open request): the named device, or the one paired device on this computer. Answers how it ended, refusals included, and, for a browser on this computer that is not connected, the URL to open it at. CLI only (`mdxserve open`).",
)
	.input(z.object({ path: absolutePath, deviceId: pairedDeviceIdSchema.optional() }))
	.output(openDocumentOutputSchema)
	.mutation(async ({ ctx, input }) => {
		const service = new OpenRequestService(
			ctx.roots,
			ctx.docs,
			ctx.auth,
			ctx.deviceConnections ?? NO_CONNECTIONS,
			ctx.permissions ?? "full",
		);
		const result = await service.open(input);
		switch (result.kind) {
			case "ok":
				return { kind: "delivered" as const, result: result.result, label: result.label };
			case "not-connected": {
				const { thisComputer } = result;
				if (thisComputer === undefined) return { kind: result.kind, label: result.label };
				return {
					kind: result.kind,
					label: result.label,
					thisComputer: {
						url: documentUrl(thisComputer.origin, result.path),
						...(thisComputer.browser ? { browser: thisComputer.browser } : {}),
					},
				};
			}
			default:
				return result;
		}
	});

export const openRequestController = { openDocument };
