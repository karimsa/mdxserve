// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CommentThread } from "@karimsa/mdxserve/src/comments/schema";
import type { CommentsModel } from "../src/comments/model";
import { Thread } from "../src/comments/Thread";

let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	vi.stubGlobal("matchMedia", () => ({
		matches: true,
		addEventListener() {},
		removeEventListener() {},
	}));
	// jsdom has no layout, so no scrolling: the active thread scrolls itself into view.
	Element.prototype.scrollIntoView = () => {};
	host = document.createElement("div");
	document.body.append(host);
	root = createRoot(host);
});

afterEach(async () => {
	await act(async () => root.unmount());
	host.remove();
	vi.unstubAllGlobals();
});

function thread(resolved: boolean): CommentThread {
	return {
		id: "beta",
		resolved,
		anchor: { heading: "Guide", block: "Alpha beta gamma", quote: "beta gamma" },
		messages: [{ id: "m1", author: "human", body: "Is this right?" }],
	} as CommentThread;
}

function deferred<Value>() {
	let resolve!: (value: Value) => void;
	const promise = new Promise<Value>((settle) => {
		resolve = settle;
	});
	return { promise, resolve };
}

function modelWith(setResolved: CommentsModel["actions"]["setResolved"]): CommentsModel {
	return {
		path: "/repo/guide.md",
		threads: [],
		views: new Map(),
		openCount: 1,
		readOnly: false,
		writesDisabled: false,
		available: true,
		actions: {
			addThread: async () => null,
			reply: async () => null,
			edit: async () => null,
			setResolved,
		},
		selectThread() {},
		popoverId: null,
		showPopover() {},
		closePopover() {},
		openInSidebar() {},
	};
}

async function render(model: CommentsModel, current: CommentThread) {
	await act(async () =>
		root.render(
			createElement(Thread, {
				thread: current,
				view: undefined,
				active: true,
				variant: "sidebar",
				model,
			}),
		),
	);
}

function button(label: string): HTMLButtonElement {
	const found = host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
	if (!found) throw new Error(`No ${label} button`);
	return found;
}

describe("a thread's Resolve and Reopen while they save", () => {
	it.each([
		{ resolved: false, label: "Resolve thread" },
		{ resolved: true, label: "Reopen thread" },
	])("shows $label as busy from the click until the answer", async ({ resolved, label }) => {
		const saving = deferred<CommentThread[] | null>();
		const setResolved = vi.fn(() => saving.promise);
		await render(modelWith(setResolved), thread(resolved));
		expect(button(label).getAttribute("aria-busy")).toBeNull();
		expect(button(label).disabled).toBe(false);

		await act(async () => button(label).click());
		expect(setResolved).toHaveBeenCalledWith("beta", !resolved, undefined);
		expect(button(label).getAttribute("aria-busy")).toBe("true");
		expect(button(label).disabled).toBe(true);
		expect(button(label).title).toBe("Saving…");

		// A failed write (null) leaves the button ready again.
		await act(async () => saving.resolve(null));
		expect(button(label).getAttribute("aria-busy")).toBeNull();
		expect(button(label).disabled).toBe(false);
	});
});
