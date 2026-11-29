import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTRPCClient, httpLink } from "@trpc/client";
import { captureCell, resolveCell, tableModelsOf } from "@mdxserve/shared/cell-anchor";
import type { AppRouter } from "../../src/api/router.js";
import { builtinRegistry as registry } from "../helpers/components.js";
import { makeRequestContext, startTestServer } from "../helpers/http.js";

/*
 * A comment on a table cell, over real HTTP: a client captures the cell from the document tree
 * `getDocument` returns, the server stores it, and after the table's rows move, are inserted
 * and are deleted, the same resolver finds the cell again (or `validate` says it cannot).
 */

const columns = `[{ key: "service", label: "Service", type: "text" }, { key: "region", label: "Region", type: "text" }, { key: "cost", label: "Cost", type: "currency", currency: "USD" }]`;

function source(rows: [string, string, number][]): string {
	const data = rows.map(
		([service, region, cost]) => `{ service: "${service}", region: "${region}", cost: ${cost} }`,
	);
	return `# Spend\n\n<DataTable id="costs" rowKey="service" columns={${columns}} data={[${data.join(", ")}]} />\n\n| Team | Owner |\n| - | - |\n| Search | Ana |\n`;
}

let root: string;
let close: () => void = () => {};

beforeEach(async () => {
	root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "mdxserve-cell-e2e-")));
});

afterEach(async () => {
	close();
	await fs.rm(root, { recursive: true, force: true });
});

async function start() {
	const { server, base } = await startTestServer(makeRequestContext(root, registry));
	close = () => server.close();
	return createTRPCClient<AppRouter>({ links: [httpLink({ url: `${base}/__mdxserve/trpc` })] });
}

describe.each(["md", "mdx"])("table cell comments over HTTP (.%s)", (extension) => {
	it("stores a cell anchor and finds its cell after the rows change", async () => {
		const file = path.join(root, `costs.${extension}`);
		await fs.writeFile(
			file,
			source([
				["Search", "EU", 1234.5],
				["Cart", "US", 88],
			]),
			"utf8",
		);
		const api = await start();
		expect((await api.getServerInfo.query()).cellAnchors).toBe(1);

		const tables = tableModelsOf((await api.getDocument.query({ path: file })).document);
		expect(tables.map((table) => table.id)).toEqual([
			"costs",
			expect.stringMatching(/^markdown-table-v2-/),
		]);
		const captured = captureCell(tables[0], 0, 2);
		if (!captured) throw new Error("not commentable");
		const added = await api.addCommentThread.mutate({
			path: file,
			anchor: {
				heading: "Spend",
				block: captured.value,
				quote: captured.value,
				cell: captured.cell,
			},
			body: "Why so high?",
		});
		const stored = added.threads[0].anchor;
		expect(stored).toEqual({
			heading: "Spend",
			block: "1234.5",
			quote: "1234.5",
			cell: {
				version: 1,
				table: "costs",
				column: { key: "cost", label: "Cost", index: 2 },
				row: { id: "Search", occurrence: 1, index: 0 },
				context: [{ column: "Region", value: "EU" }],
			},
		});
		const written = await fs.readFile(file, "utf8");
		expect(written).toMatch(/^---\ncomments:\n/);
		expect(
			written.endsWith(
				source([
					["Search", "EU", 1234.5],
					["Cart", "US", 88],
				]),
			),
		).toBe(true);

		// Reorder and insert: the cell is found on its row, wherever that row is now.
		const body = (rows: [string, string, number][]) =>
			written.slice(0, written.indexOf("---\n", 4) + 4) + source(rows);
		await fs.writeFile(
			file,
			body([
				["Ads", "EU", 5],
				["Cart", "US", 88],
				["Search", "EU", 1234.5],
			]),
			"utf8",
		);
		const moved = tableModelsOf((await api.getDocument.query({ path: file })).document);
		const [thread] = (await api.getDocComments.query({ path: file })).threads;
		expect(resolveCell(thread.anchor.cell!, thread.anchor.quote, moved)).toEqual({
			kind: "cell",
			table: 0,
			row: 2,
			column: 2,
			changed: false,
		});
		expect((await api.validateDoc.mutate({ path: file })).diagnostics).toEqual([]);

		// A changed value stays on the cell; a deleted row leaves the thread on the table.
		await fs.writeFile(file, body([["Search", "EU", 999]]), "utf8");
		const changed = tableModelsOf((await api.getDocument.query({ path: file })).document);
		expect(resolveCell(thread.anchor.cell!, thread.anchor.quote, changed)).toMatchObject({
			kind: "cell",
			changed: true,
		});
		await fs.writeFile(file, body([["Cart", "US", 88]]), "utf8");
		const result = await api.validateDoc.mutate({ path: file });
		expect(result.diagnostics).toEqual([
			expect.objectContaining({
				code: "comment-anchor",
				message: `Comment thread "${thread.id}": its cell was not found in the table "costs": row "Search", column "Cost".`,
			}),
		]);
	});

	it("upgrades a text anchor on a Markdown cell when the thread is next written", async () => {
		const file = path.join(root, `team.${extension}`);
		await fs.writeFile(file, source([]), "utf8");
		const api = await start();
		const { threadId } = await api.addCommentThread.mutate({
			path: file,
			anchor: { heading: "Spend", block: "Ana", quote: "An" },
			body: "Who?",
		});
		const tables = tableModelsOf((await api.getDocument.query({ path: file })).document);
		const captured = captureCell(tables[1], 0, 1);
		if (!captured) throw new Error("not commentable");
		const replied = await api.addCommentReply.mutate({
			path: file,
			threadId,
			body: "Ana owns it.",
			upgrade: { cell: captured.cell, value: captured.value },
		});
		const anchor = replied.threads[0].anchor;
		expect(anchor).toMatchObject({
			block: "Ana",
			quote: "Ana",
			cell: { table: tables[1].id, row: { id: "Search" } },
		});
		expect(resolveCell(anchor.cell!, anchor.quote, tables)).toEqual({
			kind: "cell",
			table: 1,
			row: 0,
			column: 1,
			changed: false,
		});
	});
});

describe.each(["md", "mdx"])("a DataTable with no rowKey over HTTP (.%s)", (extension) => {
	const table = (id: string) =>
		`<DataTable id="${id}" columns={${columns}} data={[{ service: "Search", region: "EU", cost: 1 }, { service: "Cart", region: "US", cost: 2 }]} />\n`;

	it("fails validate, and still renders, takes cell comments and saves edits", async () => {
		const file = path.join(root, `plain.${extension}`);
		await fs.writeFile(file, `# Spend\n\n${table("costs")}`, "utf8");
		const api = await start();

		const validated = await api.validateDoc.mutate({ path: file });
		expect(validated.ok).toBe(false);
		expect(validated.diagnostics).toEqual([
			expect.objectContaining({
				severity: "error",
				code: "missing-row-key",
				message: expect.stringContaining('Add rowKey="service"'),
			}),
		]);

		// The reader's table is the same one as before rowKey existed, rows found by the first column.
		const { document } = await api.getDocument.query({ path: file });
		expect(JSON.stringify(document)).not.toContain('"type":"error"');
		const [model] = tableModelsOf(document);
		expect(model.rows.map((row) => row.id)).toEqual(["Search", "Cart"]);
		const captured = captureCell(model, 1, 2);
		if (!captured) throw new Error("not commentable");
		const added = await api.addCommentThread.mutate({
			path: file,
			anchor: {
				heading: "Spend",
				block: captured.value,
				quote: captured.value,
				cell: captured.cell,
			},
			body: "Why?",
		});
		expect(added.threads[0].anchor.cell?.row?.id).toBe("Cart");

		// An edit that adds another table without rowKey is saved: the error never blocks a save.
		const node = await api.getNodeSource.query({ path: file, id: "spend" });
		const saved = await api.saveDocNode.mutate({
			path: file,
			id: "spend",
			version: node.version,
			markdown: `# Spend\n\n${table("costs")}\n${table("more")}`,
		});
		expect(saved.version).toBeDefined();
		const after = await api.validateDoc.mutate({ path: file });
		expect(after.diagnostics.map((diagnostic) => diagnostic.code)).toEqual([
			"missing-row-key",
			"missing-row-key",
		]);
	});
});
