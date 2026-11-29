import { z } from "zod";
import type { LocalFailure, LocalHandlers, LocalResult } from "@mdxserve/client/local-api";
import { loadSampleData } from "./data";
import { SampleServer } from "./service";

/** The procedures the sample answers; any other is NOT_FOUND, as on a server without it. */
type SampleProcedure =
	| "getServerInfo"
	| "listRoots"
	| "getFolderListing"
	| "getDocument"
	| "getNodeSource"
	| "searchDocs"
	| "getDocComments";

// The server's own input limits, checked again here: a service revalidates at its boundary.
const pathSchema = z.string().min(1).max(4096);
const inputs = {
	getFolderListing: z.object({ path: z.string() }),
	getDocument: z.object({ path: pathSchema, highlight: z.boolean().optional() }),
	getNodeSource: z.object({ path: pathSchema, id: z.string().min(1).max(1024) }),
	searchDocs: z.object({ query: z.string() }),
	getDocComments: z.object({ path: pathSchema }),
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
function checked<Schema extends z.ZodType, Value>(
	schema: Schema,
	input: unknown,
	run: (input: z.infer<Schema>) => LocalResult<Value>,
): Promise<LocalResult<Value>> {
	const parsed = schema.safeParse(input);
	if (!parsed.success) return Promise.resolve(failed("BAD_REQUEST", parsed.error.message));
	return Promise.resolve(run(parsed.data));
}

function found<Value>(
	result: { kind: "ok"; value: Value } | { kind: "not-found"; message: string },
): LocalResult<Value> {
	return result.kind === "ok" ? ok(result.value) : failed("NOT_FOUND", result.message);
}

/** The sample's handlers over `sample`, which is made on first use. */
export function sampleHandlers(sample: () => SampleServer): LocalHandlers<SampleProcedure> {
	return {
		getServerInfo: async () => ok(sample().info()),
		listRoots: async () => ok(sample().roots()),
		getFolderListing: (input) =>
			checked(inputs.getFolderListing, input, ({ path }) => found(sample().listing(path))),
		getDocument: (input) =>
			checked(inputs.getDocument, input, ({ path }) => found(sample().document(path))),
		getNodeSource: (input) =>
			checked(inputs.getNodeSource, input, ({ path, id }) => found(sample().nodeSource(path, id))),
		searchDocs: (input) =>
			checked(inputs.searchDocs, input, ({ query }) => ok(sample().searchDocs(query))),
		getDocComments: (input) =>
			checked(inputs.getDocComments, input, ({ path }) => found(sample().comments(path))),
	};
}

let instance: SampleServer | undefined;

/** The one sample server of this process, over the bundled data, read the first time it is asked. */
export function sampleServer(): SampleServer {
	instance ??= new SampleServer(loadSampleData());
	return instance;
}
