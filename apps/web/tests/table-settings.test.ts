// @vitest-environment jsdom
import { JSDOM } from "jsdom";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createStore, Provider, useAtomValue } from "jotai";
import { DocumentService } from "@karimsa/mdxserve/src/document/service";
import { builtinRegistry } from "@karimsa/mdxserve/tests/helpers/components";
import { TableNumbersContext } from "@mdxserve/ui/data-table/number-display";
import { Settings } from "../src/Settings";
import { NodeList } from "../src/document/nodes";
import DataTable from "../src/builtins/DataTable";
import { tableNumbersAtom } from "../src/state";

vi.mock("../src/api", () => ({ trpcClient: {} }));

const KEY = "mdxserve.tables.numbers";
const MARKDOWN =
	"| Name | Value | Share | Time |\n| --- | --- | --- | --- |\n| Alpha | 3.14159 | 12.3456% | 1234ms |\n| Beta | 1.50 | 5% | 90ms |\n| Gamma | **2.71828** | 0.5% | 7ms |";

/** What App.tsx does: the reader's choice, from the atom, around everything on the page. */
function Provided({ children }: { children: ReactNode }) {
	return createElement(TableNumbersContext, { value: useAtomValue(tableNumbersAtom) }, children);
}

/** A fresh page: a new store reads the stored choice again. */
const page = (children: ReactNode) =>
	createElement(Provider, { store: createStore() }, createElement(Provided, null, children));

let root: Root;
let host: HTMLDivElement;
let storage: Storage;
beforeEach(() => {
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	vi.stubGlobal("matchMedia", () => ({
		matches: false,
		addEventListener() {},
		removeEventListener() {},
	}));
	storage = new JSDOM("", { url: "http://localhost" }).window.localStorage;
	vi.stubGlobal("localStorage", storage);
	HTMLDialogElement.prototype.showModal = function () {
		this.open = true;
	};
	HTMLDialogElement.prototype.close = function () {
		this.open = false;
	};
	host = document.createElement("div");
	document.body.append(host);
	root = createRoot(host);
});
afterEach(async () => {
	await act(async () => root.unmount());
	host.remove();
	vi.unstubAllGlobals();
});

async function render() {
	const { tree } = new DocumentService(builtinRegistry, (relative) => relative).parse(
		MARKDOWN,
		"/docs/table.md",
	);
	await act(async () =>
		root.render(
			page([
				createElement(Settings, { key: "settings", onClose: vi.fn() }),
				createElement(NodeList, { key: "document", nodes: tree.children }),
				createElement(DataTable, {
					key: "builtin",
					id: "builtin",
					columns: [
						{ key: "count", label: "Count", type: "number" },
						{ key: "price", label: "Price", type: "currency", currency: "USD" },
						{ key: "size", label: "Size", type: "bytes", unit: "B" },
					],
					data: [{ count: 1234.5678, price: 9.999, size: 1500 }],
				}),
			]),
		),
	);
	await act(async () => {
		[...document.querySelectorAll("button")]
			.find((button) => button.textContent?.trim() === "Tables")!
			.click();
	});
	// The section is its own chunk.
	await vi.waitFor(() => expect(document.querySelector("#table-round")).not.toBeNull());
}

async function select(selector: string, value: string) {
	await act(async () => {
		const element = document.querySelector<HTMLSelectElement>(selector)!;
		element.value = value;
		element.dispatchEvent(new Event("change", { bubbles: true }));
	});
}

/** Each body cell's shown text, table by table. */
const cells = () =>
	[...document.querySelectorAll("table")].map((table) =>
		[...table.querySelectorAll("tbody tr")].map((row) =>
			[...row.querySelectorAll("td")].map((cell) => cell.textContent),
		),
	);

it("rounds to 2 places by default, and leaves currency and Markdown numbers as written", async () => {
	await render();
	expect(document.querySelector<HTMLSelectElement>("#table-round")!.value).toBe("on");
	expect(document.querySelector<HTMLSelectElement>("#table-places")!.value).toBe("2");
	expect(cells()).toEqual([
		[
			// Markdown number and percent cells are drawn as written; its durations convert.
			["Alpha", "3.14159", "12.3456%", "1.23 s"],
			["Beta", "1.50", "5%", "0.09 s"],
			["Gamma", "2.71828", "0.5%", "0.01 s"],
		],
		[["1,234.57", "$10.00", "1.46 KB"]],
	]);
	expect(document.body.textContent).toContain("3.14159 shows as 3.14");
});

it("takes effect at once and is kept in this browser, with no Save button", async () => {
	await render();
	await select("#table-places", "0");
	// At 0 places 7 ms would read 0 s: the Time column falls to ms, and its header says so.
	expect(cells()[0].map((row) => row[3])).toEqual(["1,234 ms", "90 ms", "7 ms"]);
	expect(document.querySelectorAll("table")[0].querySelector("thead")!.textContent).toContain(
		"· ms",
	);
	expect(cells()[1][0]).toEqual(["1,235", "$10.00", "1 KB"]);
	expect(JSON.parse(storage.getItem(KEY)!)).toEqual({ round: true, places: 0 });
	await select("#table-places", "4");
	expect(cells()[0].map((row) => row[3])).toEqual(["1.234 s", "0.09 s", "0.007 s"]);
	expect(cells()[1][0]).toEqual(["1,234.5678", "$10.00", "1.4648 KB"]);
	expect(
		[...document.querySelectorAll("button")].filter((button) =>
			/Save|Apply/.test(button.textContent ?? ""),
		),
	).toEqual([]);
	expect(document.body.textContent).toContain("Saved in this browser.");
});

it("off restores the tables exactly as they were and disables Decimal places", async () => {
	await render();
	await select("#table-round", "off");
	expect(document.querySelector<HTMLSelectElement>("#table-places")!.disabled).toBe(true);
	expect(cells()).toEqual([
		[
			["Alpha", "3.14159", "12.3456%", "1.234 s"],
			["Beta", "1.50", "5%", "0.09 s"],
			["Gamma", "2.71828", "0.5%", "0.007 s"],
		],
		[["1,234.5678", "$10.00", "1.46484 KB"]],
	]);
	expect(JSON.parse(storage.getItem(KEY)!)).toEqual({ round: false, places: 2 });
});

it("reads a stored choice on start, and ignores one that is not valid", async () => {
	storage.setItem(KEY, JSON.stringify({ round: true, places: 1 }));
	await render();
	expect(document.querySelector<HTMLSelectElement>("#table-places")!.value).toBe("1");
	expect(cells()[1][0][0]).toBe("1,234.6");
});

it("falls back to the default for a stored value that is not a choice", async () => {
	storage.setItem(KEY, JSON.stringify({ round: true, places: 9 }));
	await render();
	expect(document.querySelector<HTMLSelectElement>("#table-places")!.value).toBe("2");
});
