// @vitest-environment jsdom
import { act, useContext } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DocContext } from "@mdxserve/ui/document/DocContext";
import { ApiExplorerBlock, MdSection } from "../src/MdSection";
import { BlockSettingsContext } from "../src/builtins/block-settings";
import { shellInfo } from "../src/router";

const { getNodeSource, saveDocNode, invalidateDocument } = vi.hoisted(() => ({
	getNodeSource: vi.fn(),
	saveDocNode: vi.fn(),
	invalidateDocument: vi.fn(),
}));
vi.mock("../src/api", () => ({
	trpcClient: { getNodeSource: { query: getNodeSource }, saveDocNode: { mutate: saveDocNode } },
}));
vi.mock("../src/document/query", () => ({ invalidateDocument }));

const SOURCE = '<ApiExplorer id="photo-api" interfaceType="http" spec="./openapi.yaml" />';

/** Stands in for the explorer: the settings button it draws when the block gives it one. */
function Explorer() {
	const onOpenSettings = useContext(BlockSettingsContext);
	return (
		<div data-api-explorer="photo-api">
			<p>Photo API</p>
			{onOpenSettings ? <button aria-label="Edit API explorer" onClick={onOpenSettings} /> : null}
		</div>
	);
}

let host: HTMLDivElement;
let root: Root;

beforeEach(async () => {
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	vi.stubGlobal("matchMedia", () => ({
		matches: false,
		addEventListener() {},
		removeEventListener() {},
	}));
	// jsdom does not implement the native dialog lifecycle.
	HTMLDialogElement.prototype.showModal = function () {
		this.open = true;
	};
	HTMLDialogElement.prototype.close = function () {
		this.open = false;
	};
	getNodeSource.mockResolvedValue({ markdown: SOURCE, version: "v1" });
	saveDocNode.mockResolvedValue({ version: "v2" });
	host = document.createElement("div");
	document.body.append(host);
	root = createRoot(host);
});

afterEach(async () => {
	await act(async () => root.unmount());
	host.remove();
	shellInfo.permissions = "full";
	vi.clearAllMocks();
	vi.unstubAllGlobals();
});

async function show() {
	await act(async () =>
		root.render(
			<DocContext value={{ path: "/docs/plan.md" }}>
				<MdSection id="section" kind="section">
					<ApiExplorerBlock id="block">
						<Explorer />
					</ApiExplorerBlock>
				</MdSection>
			</DocContext>,
		),
	);
}

async function openSettings() {
	await act(async () => {
		host.querySelector<HTMLElement>('[aria-label="Edit API explorer"]')!.click();
	});
	// The dialog is a lazy chunk.
	await vi.waitFor(() => expect(document.querySelector("dialog")).not.toBeNull());
	return document.querySelector("dialog")!;
}

async function type(input: Element | null, value: string) {
	const element = input as HTMLInputElement | HTMLSelectElement;
	const prototype =
		element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
	await act(async () => {
		Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(element, value);
		element.dispatchEvent(
			new Event(element instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }),
		);
	});
}

const compareSelect = (dialog: Element) => dialog.querySelector('select[id$="-compare"]');
const interfaceTypeSelect = (dialog: Element) =>
	dialog.querySelector<HTMLSelectElement>('select[id$="-interface-type"]');

const buttonNamed = (dialog: Element, name: string) =>
	[...dialog.querySelectorAll("button")].find((button) => button.textContent === name)!;

it("has no pencil and no double-click editor of its own or of its section", async () => {
	await show();
	expect(host.querySelector('[aria-label="Edit builtin"]')).toBeNull();
	await act(async () => {
		host.querySelector("p")!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
	});
	expect(getNodeSource).not.toHaveBeenCalled();
});

it("opens the block's settings and saves only what changed", async () => {
	await show();
	const dialog = await openSettings();
	expect(getNodeSource).toHaveBeenCalledWith({ path: "/docs/plan.md", id: "block" });
	const [spec, blockId] = dialog.querySelectorAll("input");
	expect(spec!.value).toBe("./openapi.yaml");
	expect(blockId!.value).toBe("photo-api");
	expect(interfaceTypeSelect(dialog)!.value).toBe("http");
	expect((compareSelect(dialog) as HTMLSelectElement).value).toBe("commit");

	await type(spec!, "./v2.yaml");
	await type(compareSelect(dialog), "named");
	await type(dialog.querySelector('[aria-label="Before spec"]'), "./openapi.yaml@main");
	await act(async () => buttonNamed(dialog, "Save").click());

	expect(saveDocNode).toHaveBeenCalledWith({
		path: "/docs/plan.md",
		id: "block",
		version: "v1",
		markdown:
			'<ApiExplorer id="photo-api" interfaceType="http" spec="./v2.yaml" before="./openapi.yaml@main" />',
	});
	expect(invalidateDocument).toHaveBeenCalledWith("/docs/plan.md");
	await vi.waitFor(() => expect(document.querySelector("dialog")).toBeNull());
});

it("reads and writes the interface type, touching nothing else", async () => {
	getNodeSource.mockResolvedValue({
		markdown: '<ApiExplorer id="photo-api" spec="./openapi.yaml" interfaceType="code" />',
		version: "v1",
	});
	await show();
	const dialog = await openSettings();
	const select = interfaceTypeSelect(dialog)!;
	expect(select.value).toBe("code");
	expect([...select.options].map((option) => option.textContent)).toEqual([
		"HTTP API",
		"Code interface",
	]);
	await type(select, "http");
	await act(async () => buttonNamed(dialog, "Save").click());
	expect(saveDocNode).toHaveBeenCalledWith(
		expect.objectContaining({
			markdown: '<ApiExplorer id="photo-api" spec="./openapi.yaml" interfaceType="http" />',
		}),
	);
});

it("adds the missing interface type, HTTP API, on Save", async () => {
	getNodeSource.mockResolvedValue({
		markdown: '<ApiExplorer id="photo-api" spec="./openapi.yaml" />',
		version: "v1",
	});
	await show();
	const dialog = await openSettings();
	expect(interfaceTypeSelect(dialog)!.value).toBe("http");
	await act(async () => buttonNamed(dialog, "Save").click());
	expect(saveDocNode).toHaveBeenCalledWith(
		expect.objectContaining({
			markdown: '<ApiExplorer id="photo-api" spec="./openapi.yaml" interfaceType="http" />',
		}),
	);
});

it("writes nothing when nothing changed, or on Cancel", async () => {
	await show();
	let dialog = await openSettings();
	await act(async () => buttonNamed(dialog, "Save").click());
	await vi.waitFor(() => expect(document.querySelector("dialog")).toBeNull());
	dialog = await openSettings();
	await type(dialog.querySelector("input"), "./other.yaml");
	await act(async () => buttonNamed(dialog, "Cancel").click());
	expect(saveDocNode).not.toHaveBeenCalled();
});

it("keeps the dialog and what was typed when the save fails", async () => {
	saveDocNode.mockRejectedValue(new Error("offline"));
	await show();
	const dialog = await openSettings();
	await type(dialog.querySelector("input"), "./v2.yaml");
	await act(async () => buttonNamed(dialog, "Save").click());
	expect(dialog.querySelector('[role="alert"]')!.textContent).toContain("Couldn't save");
	expect(dialog.querySelector("input")!.value).toBe("./v2.yaml");
});

it("shows the source when an attribute is not plain text", async () => {
	getNodeSource.mockResolvedValue({
		markdown: '<ApiExplorer id="photo-api" interfaceType="http" spec={specPath} />',
		version: "v1",
	});
	await show();
	const dialog = await openSettings();
	expect(dialog.querySelector("input")).toBeNull();
	expect(dialog.querySelector("textarea")!.value).toBe(
		'<ApiExplorer id="photo-api" interfaceType="http" spec={specPath} />',
	);
});

it("has no settings button where the reader may not edit", async () => {
	shellInfo.permissions = "restricted";
	await show();
	expect(host.textContent).toContain("Photo API");
	expect(host.querySelector('[aria-label="Edit API explorer"]')).toBeNull();
});
