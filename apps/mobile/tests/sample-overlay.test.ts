import { describe, expect, it } from "@jest/globals";
import * as fc from "fast-check";
import { createLocalApiClient } from "@mdxserve/client/local-api";
import { createSampleServer, sampleHandlers } from "../src/sample-server/controller";
import { loadSampleData, type SampleData } from "../src/sample-server/data";
import { SampleOverlay, type Overlay, type OverlayStorage } from "../src/sample-server/overlay";

const START = "/sample/Examples/00-start-here.md";
const MARKDOWN = "/sample/Examples/01-markdown.md";
const KEY = "mdxserve:sample:v1";

function memoryStorage(values = new Map<string, string>()) {
	const writes: string[] = [];
	const storage: OverlayStorage & { values: Map<string, string>; writes: string[] } = {
		values,
		writes,
		getItem: async (key) => values.get(key) ?? null,
		setItem: async (key, value) => {
			writes.push(value);
			values.set(key, value);
		},
		removeItem: async (key) => {
			values.delete(key);
		},
	};
	return storage;
}

function deferred() {
	let resolve!: () => void;
	let reject!: (error: unknown) => void;
	const promise = new Promise<void>((settle, fail) => {
		resolve = settle;
		reject = fail;
	});
	return { promise, resolve, reject };
}

function clientOver(data: SampleData, storage: OverlayStorage) {
	const server = createSampleServer(data, storage);
	return createLocalApiClient(sampleHandlers(() => server));
}

const anchor = { heading: "Start here", block: "This is the sample server.", quote: "sample" };

describe("the sample server's saved changes", () => {
	it("answers a write only once it is saved (S18)", async () => {
		const storage = memoryStorage();
		const gate = deferred();
		const slow: OverlayStorage = {
			...storage,
			setItem: async (key, value) => {
				await gate.promise;
				await storage.setItem(key, value);
			},
		};
		const client = clientOver(loadSampleData(), slow);
		let answered = false;
		const write = client.addCommentThread
			.mutate({ path: START, anchor, body: "Saved?" })
			.then(() => (answered = true));
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(answered).toBe(false);
		gate.resolve();
		await write;
		expect(answered).toBe(true);
		expect(storage.values.get(KEY)).toContain("Saved?");
	});

	it("keeps the last saved state when a save fails, and says why (S19)", async () => {
		const storage = memoryStorage();
		let failing = false;
		const flaky: OverlayStorage = {
			...storage,
			setItem: async (key, value) => {
				if (failing) throw new Error("disk full");
				await storage.setItem(key, value);
			},
		};
		const client = clientOver(loadSampleData(), flaky);
		await client.addCommentThread.mutate({ path: START, anchor, body: "Kept" });
		failing = true;
		const error = (await client.addCommentThread
			.mutate({ path: START, anchor, body: "Lost" })
			.catch((caught: unknown) => caught)) as { message: string; data: { code: string } };
		expect(error.message).toMatch(/^The change was not saved on this phone: .*disk full/);
		expect(error.data.code).toBe("INTERNAL_SERVER_ERROR");
		const bodies = (await client.getDocComments.query({ path: START })).threads.flatMap((thread) =>
			thread.messages.map((message) => message.body),
		);
		expect(bodies).toContain("Kept");
		expect(bodies).not.toContain("Lost");
		failing = false;
		await client.addCommentReply.mutate({
			path: START,
			threadId: "welcome",
			body: "After",
		});
		const saved = JSON.parse(storage.values.get(KEY)!) as { documents: Record<string, unknown> };
		expect(JSON.stringify(saved.documents[START])).toContain("After");
		expect(JSON.stringify(saved.documents[START])).not.toContain("Lost");
	});

	it("saves interleaved writes in the order they were made (S20)", async () => {
		await fc.assert(
			fc.asyncProperty(
				fc.array(fc.integer({ min: 0, max: 20 }), { minLength: 1, maxLength: 8 }),
				async (delays) => {
					const storage = memoryStorage();
					const jittery: OverlayStorage = {
						...storage,
						setItem: async (key, value) => {
							await new Promise((resolve) =>
								setTimeout(resolve, delays[storage.writes.length % delays.length]),
							);
							await storage.setItem(key, value);
						},
					};
					const overlay = new SampleOverlay(jittery, "e1", (stored) => stored);
					await Promise.all(
						delays.map((_, index) =>
							overlay.change((current) => ({
								next: { ...current, trashed: [...current.trashed, String(index)] },
								answer: index,
							})),
						),
					);
					const expected = delays.map((_, index) => String(index));
					expect((await overlay.read()).trashed).toEqual(expected);
					expect(JSON.parse(storage.values.get(KEY)!).trashed).toEqual(expected);
				},
			),
			{ numRuns: 25 },
		);
	});

	it("is read back by a new process over the same storage (U18)", async () => {
		const storage = memoryStorage();
		const data = loadSampleData();
		const first = clientOver(data, storage);
		await first.addCommentReply.mutate({ path: START, threadId: "welcome", body: "Still here" });
		await first.moveDocsToTrash.mutate({ paths: [MARKDOWN] });
		const second = clientOver(data, storage);
		const { threads } = await second.getDocComments.query({ path: START });
		expect(threads[0].messages.map((message) => message.body)).toContain("Still here");
		const error = await second.getDocument
			.query({ path: MARKDOWN })
			.catch((caught: unknown) => caught as { data: { code: string } });
		expect(error).toMatchObject({ data: { code: "NOT_FOUND" } });
	});

	it("reads a stored value it cannot parse as no changes", async () => {
		const storage = memoryStorage(new Map([[KEY, "{not json"]]));
		const client = clientOver(loadSampleData(), storage);
		const { threads } = await client.getDocComments.query({ path: START });
		expect(threads.map((thread) => thread.id)).toEqual(["welcome"]);
	});

	it("carries changes over to a new edition of the data (S22)", async () => {
		const storage = memoryStorage();
		const data = loadSampleData();
		const first = clientOver(data, storage);
		await first.addCommentReply.mutate({ path: START, threadId: "welcome", body: "Kept" });
		const { version } = await first.getDocument.query({ path: START });
		const source = await first.getNodeSource.query({ path: START, id: "try-these" });
		await first.saveDocNode.mutate({
			path: START,
			id: "try-these",
			version,
			markdown: source.markdown.replace("- [ ] Tick this box", "- [x] Tick this box"),
		});
		await first.moveDocsToTrash.mutate({ paths: [MARKDOWN] });

		// The next edition: 01-markdown.md is gone and the ticked item has new words.
		const next = structuredClone(data);
		next.manifest.edition = "sha256:next";
		const [examples] = next.roots;
		delete examples.documents[MARKDOWN];
		const relabelled = JSON.stringify(examples.documents[START]).replace(
			"Tick this box",
			"Tick this other box",
		);
		examples.documents[START] = JSON.parse(relabelled);
		const second = clientOver(next, storage);
		const { threads } = await second.getDocComments.query({ path: START });
		expect(threads[0].messages.map((message) => message.body)).toContain("Kept");
		const stored = JSON.parse(storage.values.get(KEY)!) as Overlay;
		expect(stored.edition).toBe("sha256:next");
		expect(stored.trashed).toEqual([]);
		expect(stored.documents[START]).toMatchObject({ revision: 0, ticks: [] });
		expect(stored.documents[MARKDOWN]).toBeUndefined();
	});

	it("keeps a tick across editions when the item is unchanged", async () => {
		const storage = memoryStorage();
		const data = loadSampleData();
		const first = clientOver(data, storage);
		const { version } = await first.getDocument.query({ path: START });
		const source = await first.getNodeSource.query({ path: START, id: "try-these" });
		await first.saveDocNode.mutate({
			path: START,
			id: "try-these",
			version,
			markdown: source.markdown.replace("- [ ] Tick this box", "- [x] Tick this box"),
		});
		const next = { ...data, manifest: { ...data.manifest, edition: "sha256:next" } };
		const second = clientOver(next, storage);
		const again = await second.getNodeSource.query({ path: START, id: "try-these" });
		expect(again.markdown).toContain("- [x] Tick this box");
	});

	it("forgets everything when removed, and starts empty after (U21)", async () => {
		const storage = memoryStorage();
		const data = loadSampleData();
		const server = createSampleServer(data, storage);
		const client = createLocalApiClient(sampleHandlers(() => server));
		await client.addCommentReply.mutate({ path: START, threadId: "welcome", body: "Gone soon" });
		await server.forget();
		expect(storage.values.has(KEY)).toBe(false);
		const fresh = clientOver(data, storage);
		const { threads } = await fresh.getDocComments.query({ path: START });
		expect(threads[0].messages).toHaveLength(1);
	});
});
