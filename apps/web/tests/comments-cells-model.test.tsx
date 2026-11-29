// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { DocumentService } from "@karimsa/mdxserve/src/document/service";
import type { DocumentTree } from "@karimsa/mdxserve/src/document/schema";
import { builtinRegistry } from "@karimsa/mdxserve/tests/helpers/components";
import type { CommentThread } from "@karimsa/mdxserve/src/comments/schema";
import { cellAnchorFields } from "@mdxserve/client/comments/cells";
import { collectTreeBlocks } from "@mdxserve/client/comments/tree-blocks";
import { queryClient, trpc } from "../src/api";
import { useCommentsModel, type CommentsModel } from "../src/comments/model";
import { DocumentView } from "../src/document/DocumentView";

vi.mock("../src/Mermaid", () => ({ MermaidDiagram: () => null }));

// Where choosing a thread moves the page: the element it reveals.
const revealed = vi.hoisted(() => ({ targets: [] as Element[] }));
vi.mock("../src/document/reveal", async (actual) => ({
	...(await actual<typeof import("../src/document/reveal")>()),
	revealElement: (element: Element, then: () => void) => {
		revealed.targets.push(element);
		then();
	},
}));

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
	// jsdom lays nothing out: a range has no box, and the window does not scroll.
	if (!Range.prototype.getBoundingClientRect)
		Range.prototype.getBoundingClientRect = () => new DOMRect();
	vi.stubGlobal("scrollTo", () => {});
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

/** The comments model as the app shell holds it, read by the test after each render. */
const latest: { model: CommentsModel | null } = { model: null };
function Probe({ path }: { path: string }) {
	latest.model = useCommentsModel(path, 0);
	return null;
}

const SOURCE = [
	"## Costs",
	"",
	'<DataTable id="costs" rowKey="service" columns={[{ key: "service", label: "Service", type: "text" }, { key: "cost", label: "Monthly cost", type: "currency", currency: "USD" }]} data={[{ service: "Search", cost: 1234.5 }, { service: "Billing", cost: 80 }, { service: "Auth", cost: 310 }]} />',
	"",
].join("\n");
const PATH = "/repo/costs.mdx";

/** A thread on the Search row's cost, made from the tree as either client makes it. */
function threadOnSearchCost(tree: DocumentTree, resolved: boolean): CommentThread {
	const anchor = cellAnchorFields(collectTreeBlocks(tree).tables[0], 0, 1)!;
	return {
		id: "cost",
		resolved,
		anchor: { ...anchor, cell: anchor.cell! },
		messages: [{ id: "m1", author: "human", body: "Before the discount?" }],
	} as CommentThread;
}

async function renderPage(tree: DocumentTree, threads: CommentThread[]) {
	queryClient.setQueryData(trpc.getDocument.queryKey({ path: PATH }), {
		document: tree,
		version: "v",
	});
	queryClient.setQueryData(trpc.getDocComments.queryKey({ path: PATH }), {
		threads,
		diagnostics: [],
	});
	await act(async () =>
		root.render(
			createElement(
				QueryClientProvider,
				{ client: queryClient },
				createElement(DocumentView, { path: PATH }),
				createElement(Probe, { path: PATH }),
			),
		),
	);
	const article = host.querySelector("article.mdx-prose");
	if (!article) throw new Error("No article");
	return article;
}

/** The `td` of the Search row's cost, wherever the reader's sort put it; null when filtered out. */
function searchCost(article: Element): Element | null {
	return article.querySelector('tbody td[data-row="0"][data-column="1"]');
}

/** Sets a column menu's text filter, as the reader types it. */
async function filterService(article: Element, pattern: string) {
	const heading = article.querySelector('th[data-column="0"] .data-table-heading') as HTMLElement;
	await act(async () => {
		heading.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
	});
	const input = document.querySelector(
		'input[aria-label="Filter Service by regular expression"]',
	) as HTMLInputElement;
	const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
	await act(async () => {
		setValue.call(input, pattern);
		input.dispatchEvent(new Event("input", { bubbles: true }));
	});
}

describe("a cell thread on the rendered page", () => {
	it("keeps its highlight on its data cell through the reader's sort and filter", async () => {
		const tree = parse(SOURCE, PATH);
		const article = await renderPage(tree, [threadOnSearchCost(tree, false)]);
		const view = () => latest.model!.views.get("cost");
		await vi.waitFor(() => expect(view()?.resolution.state).toBe("cell"));
		const highlighted = () => {
			const range = view()?.range;
			if (!range) return null;
			const node = range.startContainer;
			return (node instanceof Element ? node : node.parentElement)?.closest("td") ?? null;
		};
		expect(highlighted()).toBe(searchCost(article));
		expect(view()?.range?.toString()).toBe("$1,234.50");

		// Ascending by cost: Billing, Auth, then Search, whose highlight goes with it.
		const costHeading = article.querySelector(
			'th[data-column="1"] .data-table-heading',
		) as HTMLElement;
		await act(async () => {
			costHeading.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
		});
		const rows = [...article.querySelectorAll("tbody tr")];
		expect(rows[2].querySelector("td")?.getAttribute("data-row")).toBe("0");
		await vi.waitFor(() => expect(highlighted()).toBe(searchCost(article)));
		expect(highlighted()?.isConnected).toBe(true);

		// Filtered out: no highlight, and choosing the thread goes to the table.
		await filterService(article, "Billing");
		expect(searchCost(article)).toBeNull();
		await vi.waitFor(() => expect(view()?.range).toBeNull());
		expect(view()?.scrollTarget?.getAttribute("data-table-id")).toBe(
			collectTreeBlocks(tree).tables[0].model.id,
		);

		// The filter cleared: the cell is drawn anew, and the highlight is on it again.
		await filterService(article, "");
		await vi.waitFor(() => expect(highlighted()).toBe(searchCost(article)));
		expect(view()?.range?.toString()).toBe("$1,234.50");
	});

	it("finds a resolved cell thread on its cell when it is chosen before the cell chunk loaded", async () => {
		const tree = parse(SOURCE, PATH);
		const article = await renderPage(tree, [threadOnSearchCost(tree, true)]);
		// Every thread is resolved: nothing has loaded the cell chunk.
		expect(latest.model!.views.size).toBe(0);
		revealed.targets.length = 0;
		await act(async () => latest.model!.selectThread("cost"));
		await vi.waitFor(() => expect(revealed.targets.length).toBe(1));
		// The cell, never the section its text would fall back to ($1,234.50 is not "1234.5").
		expect(revealed.targets[0]).toBe(searchCost(article));
	});
});
