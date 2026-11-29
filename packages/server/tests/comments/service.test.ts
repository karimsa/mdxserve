import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CommentsService } from "../../src/comments/service.js";
import { parseComments } from "../../src/comments/frontmatter.js";
import { DocsService } from "../../src/docs/service.js";
import { RootsService } from "../../src/roots/service.js";
import { fixtureRegistry as registry } from "../fixtures/registry.js";

let root: string;
let abs: string;
let comments: CommentsService;

const BODY = "# Title\n\nSome paragraph text here.\n";
const ANCHOR = { heading: "Title", block: "Some paragraph text here.", quote: "paragraph" };

beforeEach(async () => {
	root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "mdxserve-comments-svc-")));
	abs = path.join(root, "doc.md");
	await fs.writeFile(abs, BODY, "utf8");
	comments = new CommentsService(
		new DocsService(new RootsService(root, os.homedir(), [root]), registry),
	);
});

afterEach(async () => {
	await fs.rm(root, { recursive: true, force: true });
});

it("returns the id of the thread it created", async () => {
	const added = await comments.addThread({ path: abs, anchor: ANCHOR, body: "First" });
	if (added.kind !== "ok") throw new Error(added.kind);
	expect(added.threadId).toBe(added.threads[0].id);
});

it("clips an emoji-heavy block to the stored UTF-16 limit", async () => {
	const block = "😀".repeat(300);
	const added = await comments.addThread({
		path: abs,
		anchor: { heading: null, block, quote: "😀".repeat(300) },
		body: "Emoji",
	});
	if (added.kind !== "ok") throw new Error(added.kind);
	const thread = added.threads.find((candidate) => candidate.id === added.threadId);
	expect(thread).toBeDefined();
	expect(thread!.anchor.block.length).toBeLessThanOrEqual(500);
	expect(thread!.anchor.quote.length).toBeLessThanOrEqual(500);
});

async function addThread() {
	const added = await comments.addThread({ path: abs, anchor: ANCHOR, body: "First" });
	if (added.kind !== "ok") throw new Error(added.kind);
	return added.threads[0];
}

describe("CommentsService input validation", () => {
	it("rejects blank or oversized bodies and empty anchors without writing", async () => {
		const thread = await addThread();
		const before = await fs.readFile(abs, "utf8");
		const messageId = thread.messages[0].id;
		for (const body of ["", " \n\t ", "x".repeat(4001)]) {
			expect((await comments.addThread({ path: abs, anchor: ANCHOR, body })).kind).toBe(
				"invalid-input",
			);
			expect((await comments.addReply({ path: abs, threadId: thread.id, body })).kind).toBe(
				"invalid-input",
			);
			expect(
				(await comments.editMessage({ path: abs, threadId: thread.id, messageId, body })).kind,
			).toBe("invalid-input");
		}
		for (const anchor of [
			{ ...ANCHOR, block: " \n " },
			{ ...ANCHOR, quote: "  " },
		])
			expect((await comments.addThread({ path: abs, anchor, body: "ok" })).kind).toBe(
				"invalid-input",
			);
		expect(await fs.readFile(abs, "utf8")).toBe(before);
	});

	it("rejects a blank or oversized heading without writing", async () => {
		const before = await fs.readFile(abs, "utf8");
		for (const heading of ["  ", "h".repeat(301)])
			expect(
				(await comments.addThread({ path: abs, anchor: { ...ANCHOR, heading }, body: "ok" })).kind,
			).toBe("invalid-input");
		expect(await fs.readFile(abs, "utf8")).toBe(before);
	});
});

describe("CommentsService", () => {
	it("lists nothing for a doc without comments and reports a missing doc", async () => {
		expect(await comments.list(abs, false)).toEqual({ kind: "ok", threads: [], diagnostics: [] });
		expect((await comments.list(path.join(root, "nope.md"), false)).kind).toBe("not-found");
	});

	it("adds a thread with a human message, a generated id, and createdAt", async () => {
		const thread = await addThread();
		expect(thread.id).toMatch(/^[A-Za-z0-9_-]{8}$/);
		expect(thread.resolved).toBe(false);
		expect(thread.messages).toHaveLength(1);
		expect(thread.messages[0]).toMatchObject({ author: "human", body: "First" });
		expect(thread.messages[0].createdAt).toMatch(/Z$/);
		const text = await fs.readFile(abs, "utf8");
		expect(text.endsWith(BODY)).toBe(true);
		expect(parseComments(text).threads).toEqual([thread]);
	});

	it("normalizes and clips anchor text", async () => {
		const added = await comments.addThread({
			path: abs,
			anchor: { heading: "  A \n B ", block: `  ${"x".repeat(499)}  y  z`, quote: " q \t r " },
			body: "x",
		});
		if (added.kind !== "ok") throw new Error(added.kind);
		expect(added.threads[0].anchor.heading).toBe("A B");
		expect(added.threads[0].anchor.quote).toBe("q r");
		expect(added.threads[0].anchor.block).toHaveLength(500);
		expect(added.threads[0].anchor.block.endsWith("y z")).toBe(true);
	});

	it("replies, edits, resolves, and reopens", async () => {
		const thread = await addThread();
		const replied = await comments.addReply({ path: abs, threadId: thread.id, body: "Reply" });
		if (replied.kind !== "ok") throw new Error(replied.kind);
		expect(replied.threads[0].messages.map((message) => message.body)).toEqual(["First", "Reply"]);
		const edited = await comments.editMessage({
			path: abs,
			threadId: thread.id,
			messageId: replied.threads[0].messages[1].id,
			body: "Changed",
		});
		if (edited.kind !== "ok") throw new Error(edited.kind);
		expect(edited.threads[0].messages[1]).toMatchObject({ body: "Changed" });
		expect(edited.threads[0].messages[1].editedAt).toBeDefined();
		const resolved = await comments.setResolved({ path: abs, threadId: thread.id, resolved: true });
		expect(resolved).toMatchObject({ kind: "ok", threads: [{ resolved: true }] });
		const reopened = await comments.setResolved({
			path: abs,
			threadId: thread.id,
			resolved: false,
		});
		expect(reopened).toMatchObject({ kind: "ok", threads: [{ resolved: false }] });
	});

	it("returns not-found, thread-not-found, message-not-found, and not-editable", async () => {
		const missing = path.join(root, "nope.md");
		expect((await comments.addThread({ path: missing, anchor: ANCHOR, body: "x" })).kind).toBe(
			"not-found",
		);
		expect(
			(await comments.setResolved({ path: missing, threadId: "a", resolved: true })).kind,
		).toBe("not-found");
		const thread = await addThread();
		expect((await comments.addReply({ path: abs, threadId: "zzz", body: "x" })).kind).toBe(
			"thread-not-found",
		);
		expect((await comments.setResolved({ path: abs, threadId: "zzz", resolved: true })).kind).toBe(
			"thread-not-found",
		);
		expect(
			(await comments.editMessage({ path: abs, threadId: thread.id, messageId: "zzz", body: "x" }))
				.kind,
		).toBe("message-not-found");
		const text = await fs.readFile(abs, "utf8");
		await fs.writeFile(abs, text.replace("author: human", "author: agent"), "utf8");
		expect(
			(
				await comments.editMessage({
					path: abs,
					threadId: thread.id,
					messageId: thread.messages[0].id,
					body: "x",
				})
			).kind,
		).toBe("not-editable");
	});

	it("refuses to write over invalid YAML and leaves the file alone", async () => {
		const broken = "---\ntitle: [\n---\n# Body\n";
		await fs.writeFile(abs, broken, "utf8");
		const result = await comments.addThread({ path: abs, anchor: ANCHOR, body: "x" });
		expect(result.kind).toBe("invalid-frontmatter");
		expect(await fs.readFile(abs, "utf8")).toBe(broken);
	});

	it("refuses a write that would push the frontmatter past 64 KiB", async () => {
		const big = `---\ntitle: T\nnote: ${"x".repeat(64 * 1024 - 60)}\n---\n# Body\n`;
		await fs.writeFile(abs, big, "utf8");
		expect(
			(await comments.addThread({ path: abs, anchor: ANCHOR, body: "x".repeat(3000) })).kind,
		).toBe("too-large");
		expect(await fs.readFile(abs, "utf8")).toBe(big);
	});

	it("lists threads and diagnostics from a hand-edited doc", async () => {
		await fs.writeFile(abs, "---\ncomments:\n  - id: bad id\n---\n# Body\n", "utf8");
		const listed = await comments.list(abs, false);
		expect(listed).toMatchObject({ kind: "ok", threads: [] });
		if (listed.kind === "ok") expect(listed.diagnostics).toHaveLength(1);
	});

	it("keeps each of two overlapping writes", async () => {
		const results = await Promise.all(
			["a", "b", "c", "d"].map((body) => comments.addThread({ path: abs, anchor: ANCHOR, body })),
		);
		expect(results.every((result) => result.kind === "ok")).toBe(true);
		expect(parseComments(await fs.readFile(abs, "utf8")).threads).toHaveLength(4);
	});
});

describe.each(["md", "mdx"])("CommentsService on table cells (.%s)", (extension) => {
	const TABLE = "# Costs\n\n| Service | Cost |\n| - | - |\n| Search | 1234.5 |\n";
	const CELL = {
		version: 1 as const,
		table: "markdown-table-v2-abc",
		column: { label: "  Cost ", index: 1 },
		row: { id: " Search ", occurrence: 1, index: 0 },
		context: [
			{ column: " Region\n", value: " EU " },
			{ column: "   ", value: "x" },
		],
	};
	let file: string;

	beforeEach(async () => {
		file = path.join(root, `table.${extension}`);
		await fs.writeFile(file, TABLE, "utf8");
	});

	it("stores a cell anchor normalized, in the documented key order, with occurrence 1 left out", async () => {
		const added = await comments.addThread({
			path: file,
			anchor: { heading: "Costs", block: "1234.5", quote: "1234.5", cell: CELL },
			body: "High?",
		});
		if (added.kind !== "ok") throw new Error(added.kind);
		expect(added.threads[0].anchor.cell).toEqual({
			version: 1,
			table: "markdown-table-v2-abc",
			column: { label: "Cost", index: 1 },
			row: { id: "Search", occurrence: 1, index: 0 },
			context: [{ column: "Region", value: "EU" }],
		});
		const text = await fs.readFile(file, "utf8");
		expect(text).toContain(`    anchor:
      heading: Costs
      block: "1234.5"
      quote: "1234.5"
      cell:
        version: 1
        table: markdown-table-v2-abc
        column:
          label: Cost
          index: 1
        row:
          id: Search
          index: 0
        context:
          - column: Region
            value: EU
`);
		expect(text.endsWith(TABLE)).toBe(true);
	});

	it("keeps a repeated row's occurrence", async () => {
		const added = await comments.addThread({
			path: file,
			anchor: {
				heading: null,
				block: "1",
				quote: "1",
				cell: { ...CELL, row: { id: "East", occurrence: 2, index: 3 } },
			},
			body: "x",
		});
		if (added.kind !== "ok") throw new Error(added.kind);
		expect(await fs.readFile(file, "utf8")).toContain("          occurrence: 2\n");
	});

	it("upgrades a text anchor once, on a reply, an edit or a resolve, and never over a cell", async () => {
		const upgrade = { cell: CELL, value: " 1234.5 " };
		for (const write of ["reply", "edit", "resolve"] as const) {
			const added = await comments.addThread({
				path: file,
				anchor: { heading: "Costs", block: "Search 1234.5", quote: "12" },
				body: "Text",
			});
			if (added.kind !== "ok") throw new Error(added.kind);
			const threadId = added.threadId;
			const messageId = added.threads.find((thread) => thread.id === threadId)!.messages[0].id;
			const run = (value: typeof upgrade) =>
				write === "reply"
					? comments.addReply({ path: file, threadId, body: "More", upgrade: value })
					: write === "edit"
						? comments.editMessage({
								path: file,
								threadId,
								messageId,
								body: "Edited",
								upgrade: value,
							})
						: comments.setResolved({ path: file, threadId, resolved: true, upgrade: value });
			const first = await run(upgrade);
			if (first.kind !== "ok") throw new Error(first.kind);
			const upgraded = first.threads.find((thread) => thread.id === threadId)!;
			expect(upgraded.anchor).toMatchObject({ heading: "Costs", block: "1234.5", quote: "1234.5" });
			expect(upgraded.anchor.cell?.column.label).toBe("Cost");

			const again = await run({ cell: { ...CELL, table: "other" }, value: "other" });
			if (again.kind !== "ok") throw new Error(again.kind);
			expect(again.threads.find((thread) => thread.id === threadId)!.anchor).toEqual(
				upgraded.anchor,
			);
		}
		expect((await fs.readFile(file, "utf8")).endsWith(TABLE)).toBe(true);
	});

	it("refuses a blank upgrade value without writing", async () => {
		const added = await comments.addThread({ path: file, anchor: ANCHOR, body: "x" });
		if (added.kind !== "ok") throw new Error(added.kind);
		const before = await fs.readFile(file, "utf8");
		const result = await comments.setResolved({
			path: file,
			threadId: added.threadId,
			resolved: true,
			upgrade: { cell: CELL, value: " \n " },
		});
		expect(result.kind).toBe("invalid-input");
		expect(await fs.readFile(file, "utf8")).toBe(before);
	});
});
