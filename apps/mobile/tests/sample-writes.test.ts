import { beforeEach, describe, expect, it } from "@jest/globals";
import { createLocalApiClient } from "@mdxserve/client/local-api";
import { createSampleServer, sampleHandlers } from "../src/sample-server/controller";
import { loadSampleData } from "../src/sample-server/data";
import type { OverlayStorage } from "../src/sample-server/overlay";

const START = "/sample/Examples/00-start-here.md";
const TABLES = "/sample/Examples/12-data-tables.mdx";
const MARKDOWN = "/sample/Examples/01-markdown.md";

function memoryStorage(): OverlayStorage {
	const values = new Map<string, string>();
	return {
		getItem: async (key) => values.get(key) ?? null,
		setItem: async (key, value) => {
			values.set(key, value);
		},
		removeItem: async (key) => {
			values.delete(key);
		},
	};
}

let client: ReturnType<typeof createLocalApiClient>;

beforeEach(() => {
	const server = createSampleServer(loadSampleData(), memoryStorage());
	client = createLocalApiClient(sampleHandlers(() => server));
});

async function codeOf(call: Promise<unknown>) {
	const error = (await call.then(
		() => undefined,
		(caught: unknown) => caught,
	)) as { data?: { code?: string }; message?: string } | undefined;
	return error && { code: error.data?.code, message: error.message };
}

const textAnchor = {
	heading: "Start here",
	block: "This is the sample server. Its documents come with the app",
	quote: "documents",
};

describe("comments on the sample server", () => {
	it("are full permissions, so the app offers them", async () => {
		expect((await client.getServerInfo.query()).permissions).toBe("full");
	});

	it("starts a thread on selected text (U10)", async () => {
		const { threads, threadId } = await client.addCommentThread.mutate({
			path: START,
			anchor: textAnchor,
			body: "A first thought",
		});
		const thread = threads.find((candidate) => candidate.id === threadId);
		expect(threadId).toMatch(/^[A-Za-z0-9_-]{8}$/);
		expect(thread).toMatchObject({ anchor: textAnchor, resolved: false });
		expect(thread?.messages[0]).toMatchObject({ author: "human", body: "A first thought" });
		expect((await client.getDocComments.query({ path: START })).threads).toEqual(threads);
	});

	it("starts a thread on a table cell (U11)", async () => {
		const cell = {
			version: 1 as const,
			table: "people",
			column: { label: "Role", index: 1 },
			row: { id: "Ada", occurrence: 1, index: 0 },
			context: [],
		};
		const { threads, threadId } = await client.addCommentThread.mutate({
			path: TABLES,
			anchor: { heading: null, block: "Engineer", quote: "Engineer", cell },
			body: "On a cell",
		});
		expect(threads.find((thread) => thread.id === threadId)?.anchor.cell).toMatchObject({
			table: "people",
			column: { label: "Role", index: 1 },
			row: { id: "Ada", index: 0 },
		});
	});

	it("replies, edits, resolves and reopens the seeded thread (U12 to U15)", async () => {
		const replied = await client.addCommentReply.mutate({
			path: START,
			threadId: "welcome",
			body: "A reply",
		});
		const reply = replied.threads[0].messages[1];
		expect(reply).toMatchObject({ author: "human", body: "A reply" });
		const edited = await client.editComment.mutate({
			path: START,
			threadId: "welcome",
			messageId: reply.id,
			body: "A better reply",
		});
		expect(edited.threads[0].messages[1]).toMatchObject({
			body: "A better reply",
			editedAt: expect.any(String),
		});
		const resolved = await client.setCommentThreadResolved.mutate({
			path: START,
			threadId: "welcome",
			resolved: true,
		});
		expect(resolved.threads[0].resolved).toBe(true);
		const reopened = await client.setCommentThreadResolved.mutate({
			path: START,
			threadId: "welcome",
			resolved: false,
		});
		expect(reopened.threads[0].resolved).toBe(false);
	});

	it("answers as the server does for a thread or message that is not there, and a blank body", async () => {
		expect(
			await codeOf(client.addCommentReply.mutate({ path: START, threadId: "nope", body: "x" })),
		).toEqual({ code: "NOT_FOUND", message: "Comment thread not found" });
		expect(
			await codeOf(
				client.editComment.mutate({
					path: START,
					threadId: "welcome",
					messageId: "nope",
					body: "x",
				}),
			),
		).toEqual({ code: "NOT_FOUND", message: "Comment not found" });
		expect(
			(await codeOf(client.addCommentReply.mutate({ path: START, threadId: "welcome", body: " " })))
				?.code,
		).toBe("BAD_REQUEST");
		expect(
			(
				await codeOf(
					client.addCommentReply.mutate({
						path: "/sample/none.md",
						threadId: "welcome",
						body: "x",
					}),
				)
			)?.code,
		).toBe("NOT_FOUND");
	});
});

describe("task boxes on the sample server", () => {
	async function tickSecondBox(version: string) {
		const source = await client.getNodeSource.query({ path: START, id: "try-these" });
		return client.saveDocNode.mutate({
			path: START,
			id: "try-these",
			version,
			markdown: source.markdown.replace("- [ ] Tick this box", "- [x] Tick this box"),
		});
	}

	function secondItem(document: unknown): { checked: boolean | null } | undefined {
		const text = JSON.stringify(document);
		const found =
			/"checked":(true|false|null)[^{}]*?"children":\[\{"type":"paragraph","children":\[\{"type":"text","value":"Tick this box"/.exec(
				text,
			);
		return found ? { checked: JSON.parse(found[1]) as boolean | null } : undefined;
	}

	it("ticks a box: the document and its source show it, with a new version (U16)", async () => {
		const before = await client.getDocument.query({ path: START });
		const { version } = await tickSecondBox(before.version);
		expect(version).not.toBe(before.version);
		const after = await client.getDocument.query({ path: START });
		expect(after.version).toBe(version);
		expect(secondItem(after.document)).toEqual({ checked: true });
		const source = await client.getNodeSource.query({ path: START, id: "try-these" });
		expect(source.markdown).toContain("- [x] Tick this box");
		expect(source.markdown).toContain("- [ ] Select some words and choose Comment");
	});

	it("refuses a stale version, as a file changed on disk (U16)", async () => {
		const { version } = await client.getDocument.query({ path: START });
		await tickSecondBox(version);
		expect(await codeOf(tickSecondBox(version))).toEqual({
			code: "CONFLICT",
			message: "File changed on disk",
		});
	});

	it("refuses any change but one box", async () => {
		const { version } = await client.getDocument.query({ path: START });
		const source = await client.getNodeSource.query({ path: START, id: "try-these" });
		const changed = await codeOf(
			client.saveDocNode.mutate({
				path: START,
				id: "try-these",
				version,
				markdown: source.markdown.replace("Tick this box", "Tick that box"),
			}),
		);
		expect(changed).toEqual({
			code: "UNPROCESSABLE_CONTENT",
			message: "The sample server only changes checkboxes.",
		});
	});
});

describe("deleting a sample document", () => {
	it("leaves its folder, its search results and its reads (U17)", async () => {
		const answer = await client.moveDocsToTrash.mutate({ paths: [MARKDOWN] });
		expect(answer).toEqual({ deleted: [MARKDOWN], failed: [] });
		const listing = await client.getFolderListing.query({ path: "/sample/Examples" });
		expect(listing.entries.map((entry) => entry.name)).not.toContain("01-markdown.md");
		expect((await codeOf(client.getDocument.query({ path: MARKDOWN })))?.code).toBe("NOT_FOUND");
		const { results } = await client.searchDocs.query({ query: "Markdown tour" });
		expect(results.map((result) => result.path)).not.toContain(MARKDOWN);
		expect(await client.moveDocsToTrash.mutate({ paths: [MARKDOWN] })).toEqual({
			deleted: [],
			failed: [{ path: MARKDOWN, error: "Not found" }],
		});
	});
});
