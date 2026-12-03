import { describe, expect, it, jest } from "@jest/globals";
import { QueryClient } from "@tanstack/react-query";
import { closeLiveUpdates, liveUpdatesFor } from "../src/servers/live-update";
import type { SavedServer } from "../src/servers/store";

/** The roots signal of every socket opened, so a test can send it. */
const mockRootsListeners: Array<() => void> = [];

jest.mock("@mdxserve/client/live-update", () => ({
	createLiveUpdates: () => ({
		joinDocument() {},
		leaveDocument() {},
		onDocChanged: () => () => {},
		onListingChanged: () => () => {},
		onRootsChanged: (listener: () => void) => {
			mockRootsListeners.push(listener);
			return () => {};
		},
		onOpenRequest: () => () => {},
		reportFocus() {},
		close() {},
	}),
}));

/** A server in auth mode none, as `liveUpdatesFor` reads it. */
function server(id: string): SavedServer {
	return {
		id,
		name: id,
		version: "0.0.0",
		permissions: "full",
		treeSchemaVersion: 1,
		addedAt: "2026-11-28T00:00:00.000Z",
		addresses: [],
	};
}

describe("liveUpdatesFor", () => {
	it("keeps one socket per server while its address stays the same", () => {
		const queryClient = new QueryClient();
		const first = liveUpdatesFor(server("same-address"), "https://a.example", queryClient);
		expect(liveUpdatesFor(server("same-address"), "https://a.example", queryClient)).toBe(first);
	});

	it("opens a new socket after the old one was closed for a new pairing", () => {
		const queryClient = new QueryClient();
		const first = liveUpdatesFor(server("re-paired"), "https://a.example", queryClient);
		closeLiveUpdates("re-paired");
		expect(liveUpdatesFor(server("re-paired"), "https://a.example", queryClient)).not.toBe(first);
	});

	it("refetches the server's documents and listings when it is reached at another address", () => {
		const queryClient = new QueryClient();
		const documentKey = ["moved", "getDocument", { path: "/srv/a.md" }];
		const listingKey = ["moved", "getFolderListing", { path: "/srv" }];
		const otherKey = ["elsewhere", "getDocument", { path: "/srv/a.md" }];
		const original = liveUpdatesFor(server("moved"), "https://lan.example", queryClient);
		for (const key of [documentKey, listingKey, otherKey])
			queryClient.setQueryData(key, { ok: true });
		const replaced = liveUpdatesFor(server("moved"), "https://tailnet.example", queryClient);
		expect(replaced).not.toBe(original);
		expect(queryClient.getQueryState(documentKey)?.isInvalidated).toBe(true);
		expect(queryClient.getQueryState(listingKey)?.isInvalidated).toBe(true);
		expect(queryClient.getQueryState(otherKey)?.isInvalidated).toBe(false);
	});

	it("reads the server's roots and documents again when its folders change", () => {
		const queryClient = new QueryClient();
		liveUpdatesFor(server("roots-moved"), "https://a.example", queryClient);
		const rootsChanged = mockRootsListeners.at(-1);
		const documentKey = ["roots-moved", "getDocument", { path: "/srv/a.md" }];
		const rootsKey = ["roots-moved", "listRoots", {}];
		for (const key of [documentKey, rootsKey]) queryClient.setQueryData(key, { ok: true });
		rootsChanged?.();
		expect(queryClient.getQueryState(documentKey)?.isInvalidated).toBe(true);
		expect(queryClient.getQueryState(rootsKey)?.isInvalidated).toBe(true);
	});
});
