import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";
import type { KnownServer } from "../src/servers/store";
import { useImageToken } from "../src/servers/use-session";

/** What the session answers: no token while its refresh cannot reach the server, then one. */
const mockSessions = { answers: [] as Array<string | undefined>, held: true };
jest.mock("../src/servers/sessions", () => ({
	serverSessions: {
		token: async () => mockSessions.answers.shift(),
		has: async () => mockSessions.held,
		onEnded: () => () => {},
	},
}));

const ORIGIN = "https://box.tail1.ts.net";
const SERVER: KnownServer = {
	id: "5b0c7a4e-2f1d-4c8b-9a3e-6d2f1b0c7a4e",
	name: "box",
	version: "0.7.0",
	permissions: "full",
	treeSchemaVersion: 1,
	auth: "jwt",
	addedAt: "2026-11-27T12:00:00.000Z",
	addresses: [{ url: ORIGIN, source: "qr" }],
};

const clients: QueryClient[] = [];
function wrapper({ children }: { children: ReactNode }) {
	const client = new QueryClient();
	clients.push(client);
	return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

afterEach(() => {
	// The token is read again on an interval: stop it, so the test run can end.
	for (const client of clients.splice(0)) client.clear();
});

describe("the token a document's images carry", () => {
	it("is read again soon when the session holds one it could not refresh, instead of caching none", async () => {
		mockSessions.answers = [undefined, "token"];
		mockSessions.held = true;
		const { result, unmount } = await renderHook(() => useImageToken(SERVER, ORIGIN), { wrapper });
		await waitFor(() => expect(result.current).toBe("token"), { timeout: 4000 });
		await unmount();
	});

	it("is none, without asking again, once the session has ended", async () => {
		mockSessions.answers = [undefined, "never"];
		mockSessions.held = false;
		const { result, unmount } = await renderHook(() => useImageToken(SERVER, ORIGIN), { wrapper });
		await new Promise((resolve) => setTimeout(resolve, 1500));
		expect(result.current).toBeUndefined();
		expect(mockSessions.answers).toEqual(["never"]);
		await unmount();
	});
});
