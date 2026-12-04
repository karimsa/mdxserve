import AsyncStorage from "@react-native-async-storage/async-storage";
import { z } from "zod";
import type { LocalFailure, LocalHandlers, LocalResult } from "@mdxserve/client/local-api";
import {
	cellUpgradeInputSchema,
	COMMENT_ID_PATTERN,
	commentAnchorInputSchema,
	commentBodyInputSchema,
} from "@mdxserve/shared/comments-schema";
import { loadSampleData } from "./data";
import { SampleOverlay, type OverlayStorage } from "./overlay";
import { SampleServer, type CommentWrite, type SaveNodeResult } from "./service";

/** The procedures the sample answers; any other is NOT_FOUND, as on a server without it. */
type SampleProcedure =
	| "getServerInfo"
	| "listRoots"
	| "getFolderListing"
	| "getDocument"
	| "getNodeSource"
	| "getApiExplorer"
	| "saveDocNode"
	| "searchDocs"
	| "getDocComments"
	| "addCommentThread"
	| "addCommentReply"
	| "editComment"
	| "setCommentThreadResolved"
	| "moveDocsToTrash";

// The server's own input limits, checked again here: a service revalidates at its boundary.
const pathSchema = z.string().min(1).max(4096);
const commentIdSchema = z.string().regex(COMMENT_ID_PATTERN);
const inputs = {
	getFolderListing: z.object({ path: z.string() }),
	getDocument: z.object({ path: pathSchema, highlight: z.boolean().optional() }),
	getNodeSource: z.object({ path: pathSchema, id: z.string().min(1).max(1024) }),
	getApiExplorer: z.object({ path: pathSchema, id: z.string().min(1).max(1024) }),
	saveDocNode: z.object({
		path: pathSchema,
		id: z.string().min(1).max(1024),
		version: z.string().min(1).max(128),
		markdown: z.string().max(256 * 1024),
	}),
	searchDocs: z.object({ query: z.string() }),
	getDocComments: z.object({ path: pathSchema }),
	addCommentThread: z.object({
		path: pathSchema,
		anchor: commentAnchorInputSchema,
		body: commentBodyInputSchema,
	}),
	addCommentReply: z.object({
		path: pathSchema,
		threadId: commentIdSchema,
		body: commentBodyInputSchema,
		upgrade: cellUpgradeInputSchema.optional(),
	}),
	editComment: z.object({
		path: pathSchema,
		threadId: commentIdSchema,
		messageId: commentIdSchema,
		body: commentBodyInputSchema,
		upgrade: cellUpgradeInputSchema.optional(),
	}),
	setCommentThreadResolved: z.object({
		path: pathSchema,
		threadId: commentIdSchema,
		resolved: z.boolean(),
		upgrade: cellUpgradeInputSchema.optional(),
	}),
	moveDocsToTrash: z.object({ paths: z.array(z.string().min(1)).min(1).max(500) }),
};

function ok<Value>(value: Value): LocalResult<Value> {
	return { kind: "ok", value };
}

function failed(
	code: LocalFailure["code"],
	message: string,
): { kind: "failed"; failure: LocalFailure } {
	return { kind: "failed", failure: { code, message } };
}

/** `run` with `input` checked by `schema`; a bad input is BAD_REQUEST, as on the server. */
async function checked<Schema extends z.ZodType, Value>(
	schema: Schema,
	input: unknown,
	run: (input: z.infer<Schema>) => Promise<LocalResult<Value>>,
): Promise<LocalResult<Value>> {
	const parsed = schema.safeParse(input);
	if (!parsed.success) return failed("BAD_REQUEST", parsed.error.message);
	return run(parsed.data);
}

function found<Value>(
	result: { kind: "ok"; value: Value } | { kind: "not-found"; message: string },
): LocalResult<Value> {
	return result.kind === "ok" ? ok(result.value) : failed("NOT_FOUND", result.message);
}

/** A comment write's failure, with the server's code and words (`comments/controller.ts`). */
function commentAnswer<Value>(result: CommentWrite<Value>): LocalResult<Value> {
	switch (result.kind) {
		case "ok":
			return ok(result.value);
		case "not-found":
			return failed("NOT_FOUND", result.message);
		case "thread-not-found":
			return failed("NOT_FOUND", "Comment thread not found");
		case "thread-full":
			return failed("PAYLOAD_TOO_LARGE", "This thread has reached its 100-comment limit");
		case "message-not-found":
			return failed("NOT_FOUND", "Comment not found");
		case "not-editable":
			return failed("FORBIDDEN", "Only human comments can be edited");
		case "invalid-input":
			return failed("BAD_REQUEST", result.message);
	}
}

function saveAnswer(result: SaveNodeResult): LocalResult<{ version: string }> {
	switch (result.kind) {
		case "ok":
			return ok(result.value);
		case "not-found":
			return failed("NOT_FOUND", result.message);
		case "conflict":
			return failed("CONFLICT", "File changed on disk");
		case "not-a-tick":
			return failed("UNPROCESSABLE_CONTENT", "The sample server only changes checkboxes.");
	}
}

/**
 * The sample's handlers over `sample`, which is made on first use. A write that could not be
 * saved on the phone throws, which the local client answers as INTERNAL_SERVER_ERROR with its
 * message.
 */
export function sampleHandlers(sample: () => SampleServer): LocalHandlers<SampleProcedure> {
	return {
		getServerInfo: async () => ok(sample().info()),
		listRoots: async () => ok(sample().roots()),
		getFolderListing: (input) =>
			checked(inputs.getFolderListing, input, async ({ path }) =>
				found(await sample().listing(path)),
			),
		getDocument: (input) =>
			checked(inputs.getDocument, input, async ({ path }) => found(await sample().document(path))),
		getNodeSource: (input) =>
			checked(inputs.getNodeSource, input, async ({ path, id }) =>
				found(await sample().nodeSource(path, id)),
			),
		getApiExplorer: (input) =>
			checked(inputs.getApiExplorer, input, async ({ path, id }) =>
				found(await sample().apiExplorer(path, id)),
			),
		saveDocNode: (input) =>
			checked(inputs.saveDocNode, input, async (valid) =>
				saveAnswer(await sample().saveNode(valid)),
			),
		searchDocs: (input) =>
			checked(inputs.searchDocs, input, async ({ query }) => ok(await sample().searchDocs(query))),
		getDocComments: (input) =>
			checked(inputs.getDocComments, input, async ({ path }) =>
				found(await sample().comments(path)),
			),
		addCommentThread: (input) =>
			checked(inputs.addCommentThread, input, async (valid) =>
				commentAnswer(await sample().addThread(valid)),
			),
		addCommentReply: (input) =>
			checked(inputs.addCommentReply, input, async (valid) =>
				commentAnswer(await sample().addReply(valid)),
			),
		editComment: (input) =>
			checked(inputs.editComment, input, async (valid) =>
				commentAnswer(await sample().editMessage(valid)),
			),
		setCommentThreadResolved: (input) =>
			checked(inputs.setCommentThreadResolved, input, async (valid) =>
				commentAnswer(await sample().setResolved(valid)),
			),
		moveDocsToTrash: (input) =>
			checked(inputs.moveDocsToTrash, input, async ({ paths }) => ok(await sample().trash(paths))),
	};
}

/** Where the sample keeps the reader's changes: AsyncStorage, which Expo Go ships. */
const deviceOverlayStorage: OverlayStorage = {
	getItem: (key) => AsyncStorage.getItem(key),
	setItem: (key, value) => AsyncStorage.setItem(key, value),
	removeItem: (key) => AsyncStorage.removeItem(key),
};

/**
 * The sample server over `data`, with the reader's changes kept in `storage`.
 * @internal Exported for its tests, which give it storage of their own.
 */
export function createSampleServer(
	data: ReturnType<typeof loadSampleData>,
	storage: OverlayStorage,
): SampleServer {
	const holder: { server?: SampleServer } = {};
	// Reconciling an overlay of another edition needs the data: the server, read after it is made.
	const overlay = new SampleOverlay(storage, data.manifest.edition, (stored) =>
		holder.server ? holder.server.reconcile(stored) : stored,
	);
	holder.server = new SampleServer(data, overlay);
	return holder.server;
}

let instance: SampleServer | undefined;

/** The one sample server of this process, over the bundled data, read the first time it is asked. */
export function sampleServer(): SampleServer {
	instance ??= createSampleServer(loadSampleData(), deviceOverlayStorage);
	return instance;
}

/** Forget the reader's changes to the sample, also when it was never used in this process. */
export async function forgetSampleChanges(): Promise<void> {
	if (instance) await instance.forget();
	else await SampleOverlay.forget(deviceOverlayStorage);
}
