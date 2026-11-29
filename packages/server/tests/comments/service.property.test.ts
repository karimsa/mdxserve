import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { CommentsService } from "../../src/comments/service.js";
import { parseComments } from "../../src/comments/frontmatter.js";
import { MAX_YAML_BYTES, parseMetadata } from "../../src/docs/metadata.js";
import { bodyLines, leadingFrontmatter } from "../../src/docs/frontmatter.js";
import { DocsService } from "../../src/docs/service.js";
import { RootsService } from "../../src/roots/service.js";
import { fixtureRegistry as registry } from "../fixtures/registry.js";

let root: string;
let counter = 0;

beforeEach(async () => {
	root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "mdxserve-comments-prop-")));
});

afterEach(async () => {
	await fs.rm(root, { recursive: true, force: true });
});

const startArb = fc.constantFrom(
	"# Title\n\nBody text.\n",
	"---\ntitle: Hello\ndescription: d\n---\n# Title\n\nBody.\n",
	"---\n---\nNo heading\n",
	"﻿---\r\ntitle: Crlf\r\n---\r\nLine\r\n\r\ntext",
	"---\ntitle: Dashes\n---\n---\nnot frontmatter\n---\n",
	"",
);

const textArb = fc.oneof(
	fc.string({ minLength: 1, maxLength: 120 }),
	fc.constantFrom("---", "a\n---\nb", "x: y", "é🙂\n", "  padded  "),
);

const stepArb = fc.oneof(
	fc.record({ kind: fc.constant("thread" as const), body: textArb, quote: textArb }),
	fc.record({ kind: fc.constant("reply" as const), pick: fc.nat(), body: textArb }),
	fc.record({ kind: fc.constant("edit" as const), pick: fc.nat(), body: textArb }),
	fc.record({ kind: fc.constant("resolve" as const), pick: fc.nat(), resolved: fc.boolean() }),
	fc.record({ kind: fc.constant("bad-thread" as const), id: fc.constant("nope") }),
);

describe("CommentsService properties", () => {
	it("keeps the body, page metadata, and size limit through any mutation sequence", async () => {
		await fc.assert(
			fc.asyncProperty(startArb, fc.array(stepArb, { maxLength: 8 }), async (start, steps) => {
				const abs = path.join(root, `doc-${counter++}.md`);
				await fs.writeFile(abs, start, "utf8");
				const service = new CommentsService(
					new DocsService(new RootsService(root, os.homedir(), [root]), registry),
				);
				const bodyBefore = bodyLines(start);
				const metadataBefore = parseMetadata(start).metadata;
				for (const step of steps) {
					const before = await fs.readFile(abs, "utf8");
					const threads = parseComments(before).threads;
					const thread = threads.length
						? threads[("pick" in step ? step.pick : 0) % threads.length]
						: undefined;
					const anchor = { heading: null, block: "b", quote: "q" };
					let result;
					if (step.kind === "thread") {
						result = await service.addThread({
							path: abs,
							anchor: { ...anchor, quote: step.quote.trim() || "q" },
							body: step.body.trim() || "b",
						});
					} else if (step.kind === "reply") {
						result = await service.addReply({
							path: abs,
							threadId: thread?.id ?? "none",
							body: step.body.trim() || "b",
						});
					} else if (step.kind === "edit") {
						result = await service.editMessage({
							path: abs,
							threadId: thread?.id ?? "none",
							messageId: thread?.messages[0].id ?? "none",
							body: step.body.trim() || "b",
						});
					} else if (step.kind === "resolve") {
						result = await service.setResolved({
							path: abs,
							threadId: thread?.id ?? "none",
							resolved: step.resolved,
						});
					} else {
						result = await service.addReply({ path: abs, threadId: step.id, body: "b" });
					}
					const after = await fs.readFile(abs, "utf8");
					if (result.kind !== "ok") expect(after).toBe(before);
					expect(bodyLines(after)).toEqual(bodyBefore);
					expect(parseMetadata(after).metadata).toEqual(metadataBefore);
					expect(
						Buffer.byteLength(leadingFrontmatter(after)?.value ?? "", "utf8"),
					).toBeLessThanOrEqual(MAX_YAML_BYTES);
					if (result.kind === "ok") expect(result.threads).toEqual(parseComments(after).threads);
				}
			}),
			{ numRuns: 40 },
		);
	}, 60_000);
});

/** Any cell anchor the input schema accepts, whitespace that normalizing removes included. */
const spaced = (max: number) => fc.string({ maxLength: max });
const cellArb = fc.record(
	{
		version: fc.constant(1 as const),
		table: fc.string({ minLength: 1, maxLength: 200 }),
		column: fc.record(
			{
				key: fc.string({ minLength: 1, maxLength: 120 }),
				label: spaced(120),
				index: fc.integer({ min: 0, max: 9999 }),
			},
			{ requiredKeys: ["label", "index"] },
		),
		row: fc.record({
			id: spaced(120),
			occurrence: fc.integer({ min: 1, max: 1_000_000 }),
			index: fc.integer({ min: 0, max: 1_000_000 }),
		}),
		context: fc.array(
			fc.record(
				{ column: fc.string({ minLength: 1, maxLength: 80 }), value: spaced(80) },
				{ requiredKeys: ["column"] },
			),
			{ maxLength: 3 },
		),
	},
	{ requiredKeys: ["version", "table", "column", "context"] },
);

describe("CommentsService cell anchor properties", () => {
	it("stores any accepted cell anchor so it reads back, upgrades once, and touches only the frontmatter", async () => {
		await fc.assert(
			fc.asyncProperty(
				startArb,
				cellArb,
				cellArb,
				fc.string({ minLength: 1, maxLength: 40 }).filter((text) => text.trim() !== ""),
				async (start, cell, upgrade, value) => {
					const abs = path.join(root, `cell-${counter++}.mdx`);
					await fs.writeFile(abs, start, "utf8");
					const service = new CommentsService(
						new DocsService(new RootsService(root, os.homedir(), [root]), registry),
					);
					const bodyBefore = bodyLines(start);
					const onCell = await service.addThread({
						path: abs,
						anchor: { heading: null, block: value, quote: value, cell },
						body: "b",
					});
					const onText = await service.addThread({
						path: abs,
						anchor: { heading: null, block: "b", quote: "q" },
						body: "b",
					});
					if (onCell.kind !== "ok" || onText.kind !== "ok") throw new Error("not added");
					for (const threadId of [onCell.threadId, onText.threadId])
						await service.setResolved({
							path: abs,
							threadId,
							resolved: true,
							upgrade: { cell: upgrade, value },
						});
					const after = await fs.readFile(abs, "utf8");
					const parsed = parseComments(after);
					expect(parsed.diagnostics).toEqual([]);
					const stored = parsed.threads.find((thread) => thread.id === onCell.threadId)!;
					const upgraded = parsed.threads.find((thread) => thread.id === onText.threadId)!;
					// The first write's cell stays; the text thread takes the upgrade.
					expect(stored.anchor.cell?.table).toBe(cell.table);
					expect(stored.anchor.cell?.row?.occurrence).toBe(cell.row?.occurrence);
					expect(upgraded.anchor.cell?.table).toBe(upgrade.table);
					expect(upgraded.anchor.quote).toBe(value.replace(/\s+/g, " ").trim());
					expect(bodyLines(after)).toEqual(bodyBefore);
				},
			),
			{ numRuns: 25 },
		);
	}, 60_000);
});
