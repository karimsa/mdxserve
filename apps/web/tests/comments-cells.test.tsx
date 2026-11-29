// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { DocumentService } from "@karimsa/mdxserve/src/document/service";
import type { DocumentTree } from "@karimsa/mdxserve/src/document/schema";
import { builtinRegistry } from "@karimsa/mdxserve/tests/helpers/components";
import { cellAnchorFields, resolveThread } from "@mdxserve/client/comments/cells";
import { collectTreeBlocks } from "@mdxserve/client/comments/tree-blocks";
import { queryClient, trpc } from "../src/api";
import { captureCellSelection, cellsIndexOf, resolveWithCells } from "../src/comments/cells";
import { collectDoc } from "../src/comments/dom";
import { DocumentView } from "../src/document/DocumentView";

vi.mock("../src/Mermaid", () => ({ MermaidDiagram: () => null }));

const REPO = resolve(__dirname, "../../..");

/** Documents with Markdown tables and DataTables (column groups among them). */
const DOCUMENTS = ["example/01-markdown.md", "example/12-data-tables.mdx"];

function parse(source: string, path: string): DocumentTree {
	return new DocumentService(builtinRegistry, (relative) => relative).parse(source, path).tree;
}

const REDUCED_MOTION_NOTICE = "You have Reduced Motion enabled on your device.";
const consoleWarn = console.warn;
beforeAll(() => {
	vi.spyOn(console, "warn").mockImplementation((message?: unknown, ...rest: unknown[]) => {
		if (typeof message === "string" && message.startsWith(REDUCED_MOTION_NOTICE)) return;
		consoleWarn(message, ...rest);
	});
});
afterAll(() => vi.mocked(console.warn).mockRestore());

let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	vi.stubGlobal("matchMedia", () => ({
		matches: true,
		addEventListener() {},
		removeEventListener() {},
	}));
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			unobserve() {}
			disconnect() {}
		},
	);
	queryClient.clear();
	host = document.createElement("div");
	document.body.append(host);
	root = createRoot(host);
});

afterEach(async () => {
	await act(async () => root.unmount());
	host.remove();
	queryClient.clear();
	vi.unstubAllGlobals();
});

async function renderArticle(tree: DocumentTree, path: string): Promise<Element> {
	queryClient.setQueryData(trpc.getDocument.queryKey({ path }), { document: tree, version: "v" });
	await act(async () =>
		root.render(
			createElement(
				QueryClientProvider,
				{ client: queryClient },
				createElement(DocumentView, { path }),
			),
		),
	);
	const article = host.querySelector("article.mdx-prose");
	if (!article) throw new Error("No article");
	return article;
}

function select(start: { node: Text; offset: number }, end: { node: Text; offset: number }) {
	const range = document.createRange();
	range.setStart(start.node, start.offset);
	range.setEnd(end.node, end.offset);
	const selection = window.getSelection() as Selection;
	selection.removeAllRanges();
	selection.addRange(range);
	return selection;
}

/** A selection of the middle of a cell's first text, as a reader drags across part of it. */
function selectInside(element: Element): Selection {
	const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
	let text = walker.nextNode() as Text | null;
	while (text && text.data.trim() === "") text = walker.nextNode() as Text | null;
	if (!text) throw new Error("A cell with no text");
	const middle = Math.max(1, Math.floor(text.data.length / 2));
	return select({ node: text, offset: middle - 1 }, { node: text, offset: middle });
}

/** Sorts a table by a column, as Space on its header does: once ascending, twice descending. */
async function sortBy(article: Element, table: string, column: number, presses = 2) {
	const wrapper = [...article.querySelectorAll("[data-table-id]")].find(
		(element) => element.getAttribute("data-table-id") === table,
	);
	const heading = wrapper?.querySelector(`th[data-column="${column}"] .data-table-heading`);
	if (!heading) throw new Error(`No header ${column} in ${table}`);
	for (let press = 0; press < presses; press++)
		await act(async () => {
			heading.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
		});
}

function cellOf(article: Element, table: string, row: number | null, column: number) {
	const wrapper = [...article.querySelectorAll("[data-table-id]")].find(
		(element) => element.getAttribute("data-table-id") === table,
	);
	return wrapper?.querySelector(
		row === null
			? `thead th[data-column="${column}"]`
			: `tbody td[data-row="${row}"][data-column="${column}"]`,
	);
}

/** Each document under its own extension and the other one: `.md` and `.mdx` must agree. */
const CASES = DOCUMENTS.flatMap((file) => {
	const other = file.endsWith(".mdx")
		? file.replace(/\.mdx$/, ".md")
		: file.replace(/\.md$/, ".mdx");
	return [
		{ file, path: `/repo/${file}` },
		{ file, path: `/repo/${other}` },
	];
});

describe.each(CASES)("a comment on a table cell, for $path", ({ file, path }) => {
	const source = readFileSync(resolve(REPO, file), "utf8");

	/**
	 * Every filled cell and header of every table: taken from the tree as the app takes it, it
	 * is found on the `td` or `th` with its row and column; taken from a selection inside that
	 * cell as the web takes it, it is found on the same cell in the tree.
	 */
	async function expectParity(article: Element, tree: DocumentTree) {
		const treeBlocks = collectTreeBlocks(tree);
		const doc = collectDoc(article);
		const index = cellsIndexOf(doc, path);
		let checked = 0;
		for (const table of treeBlocks.tables) {
			const rows = Math.min(table.model.rows.length, 4);
			for (let row = -1; row < rows; row++)
				for (let column = 0; column < table.model.columns.length; column++) {
					const at = row === -1 ? null : row;
					const fromApp = cellAnchorFields(table, at, column);
					if (!fromApp) continue;
					const found = resolveWithCells(doc, index, fromApp);
					expect(found.resolution).toMatchObject({
						state: "cell",
						table: table.model.id,
						row: at,
						column,
						changed: false,
					});
					const element = cellOf(article, table.model.id, at, column);
					expect(element, `${table.model.id} ${row}:${column}`).toBeTruthy();
					// The highlight is the value the cell shows, whatever its unit or rounding.
					expect(found.range?.toString().trim()).toBe(
						(
							element!.querySelector(
								at === null ? ".data-table-heading > span" : ".data-table-value",
							)?.textContent ?? ""
						).trim(),
					);
					const fromWeb = captureCellSelection(selectInside(element!), path, article);
					expect(fromWeb?.cell).toEqual(fromApp.cell);
					expect(resolveThread(fromWeb!, treeBlocks.index)).toMatchObject({
						state: "cell",
						row: at,
						column,
					});
					checked++;
				}
		}
		return checked;
	}

	it("is found on the same cell in both clients, before and after the table is sorted", async () => {
		const tree = parse(source, path);
		const article = await renderArticle(tree, path);
		const tables = collectTreeBlocks(tree).tables;
		expect(tables.length).toBeGreaterThan(0);
		expect(await expectParity(article, tree)).toBeGreaterThan(10);
		for (const table of tables) await sortBy(article, table.model.id, 0);
		expect(await expectParity(article, tree)).toBeGreaterThan(10);
	}, 60_000);
});

/** A Markdown table with a converted duration, and a DataTable whose cells are formatted. */
const SOURCE = [
	"## Costs",
	"",
	"| Name | Duration |",
	"| ---- | -------- |",
	"| Alpha | 1500ms |",
	"| Beta | 250ms |",
	"",
	'<DataTable id="costs" rowKey="service" columns={[{ key: "service", label: "Service", type: "text" }, { key: "cost", label: "Monthly cost", type: "currency", currency: "USD" }]} data={[{ service: "Search", cost: 1234.5 }, { service: "Billing", cost: 80 }]} />',
	"",
].join("\n");

describe.each([".md", ".mdx"])("table cells on the web (%s)", (extension) => {
	const path = `/repo/cells${extension}`;
	// A Markdown document has no components: its DataTable is text.
	const builtin = extension === ".mdx";

	it("comments on a converted cell with its value as written, and finds an old text anchor on it", async () => {
		const tree = parse(SOURCE, path);
		const article = await renderArticle(tree, path);
		const markdown = collectTreeBlocks(tree).tables[0];
		const cell = cellOf(article, markdown.model.id, 0, 1)!;
		expect(cell.querySelector(".data-table-value")?.textContent).toBe("1.5 s");
		const doc = collectDoc(article);
		const anchor = captureCellSelection(selectInside(cell), path, article);
		expect(anchor).toMatchObject({ heading: "Costs", quote: "1500ms", block: "1500ms" });
		// A comment made by text on the cell before it was converted.
		const legacy = { heading: "Costs", block: "1500ms", quote: "1500ms" };
		const found = resolveWithCells(doc, cellsIndexOf(doc, path), legacy);
		expect(found.resolution).toMatchObject({ state: "cell", row: 0, column: 1 });
		expect(found.range?.toString()).toBe("1.5 s");
		expect(found.label).toBe("Alpha · Duration");
		expect(found.upgrade).toEqual({ cell: anchor!.cell, value: "1500ms" });
	});

	it.runIf(builtin)("keeps a builtin cell's highlight on its data cell when sorted", async () => {
		const tree = parse(SOURCE, path);
		const article = await renderArticle(tree, path);
		const costs = collectTreeBlocks(tree).tables[1];
		const id = costs.model.id;
		const anchor = cellAnchorFields(costs, 0, 1)!;
		expect(anchor.quote).toBe("1234.5");
		// Ascending by cost: Billing (80) first, then Search.
		await sortBy(article, id, 1, 1);
		const table = cellOf(article, id, null, 0)!.closest("table")!;
		const rows = [...table.querySelectorAll("tbody tr")];
		expect(rows[1].querySelector("td")?.getAttribute("data-row")).toBe("0");
		const doc = collectDoc(article);
		const found = resolveWithCells(doc, cellsIndexOf(doc, path), anchor);
		expect(found.resolution).toMatchObject({ state: "cell", row: 0, column: 1 });
		expect(found.range?.toString()).toBe("$1,234.50");
		expect(found.scrollTarget).toBe(cellOf(article, id, 0, 1));
		expect(found.label).toBe("Search · Monthly cost");
		expect(found.note).toBeUndefined();
	});

	it.runIf(builtin)(
		"shows a thread whose row is gone on its table, and one whose value changed on its cell",
		async () => {
			const tree = parse(SOURCE, path);
			const costs = collectTreeBlocks(tree).tables[1];
			const billing = cellAnchorFields(costs, 1, 1)!;
			const search = cellAnchorFields(costs, 0, 1)!;
			const edited = parse(
				SOURCE.replace(', { service: "Billing", cost: 80 }', "").replace("1234.5", "99"),
				path,
			);
			const article = await renderArticle(edited, path);
			const doc = collectDoc(article);
			const index = cellsIndexOf(doc, path);
			const gone = resolveWithCells(doc, index, billing);
			expect(gone.resolution).toMatchObject({ state: "table", table: costs.model.id });
			expect(gone.range).toBeNull();
			expect(gone.scrollTarget?.getAttribute("data-table-id")).toBe(costs.model.id);
			expect(gone.note).toBe("Original cell not found. Showing on the table.");
			const changed = resolveWithCells(doc, index, search);
			expect(changed.resolution).toMatchObject({ state: "cell", changed: true });
			expect(changed.note).toBe("This cell has changed since the comment was written.");
		},
	);
});
