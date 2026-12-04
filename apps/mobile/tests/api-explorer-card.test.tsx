import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { DocContext } from "@mdxserve/ui/document/DocContext";
import { ApiExplorerCard, ApiExplorerServerContext } from "../src/document/ApiExplorerCard";
import type { SavedServer } from "../src/servers/store";

/** What `getApiExplorer` answers, by block id; an id it lacks fails as an older server would. */
const mockAnswers: Record<string, unknown> = {};
jest.mock("../src/servers/server-query", () => ({
	useServerQueryOptions: () => (_server: unknown, procedure: string, input: { id: string }) => ({
		queryKey: ["server", procedure, input],
		queryFn: async () => {
			if (!(input.id in mockAnswers)) throw new Error("No procedure getApiExplorer");
			return mockAnswers[input.id];
		},
		retry: false,
	}),
}));

const SERVER = { id: "server" } as SavedServer;

const clients: QueryClient[] = [];
afterEach(() => {
	// Stop each query client's garbage collection timers, so the test run can end.
	for (const client of clients.splice(0)) client.clear();
});

function wrapper({ children }: { children: ReactNode }) {
	const client = new QueryClient();
	clients.push(client);
	return (
		<QueryClientProvider client={client}>
			<ApiExplorerServerContext value={SERVER}>
				<DocContext value={{ path: "/docs/plan.md" }}>{children}</DocContext>
			</ApiExplorerServerContext>
		</QueryClientProvider>
	);
}

describe("an ApiExplorer block in the app (S57)", () => {
	it("is a card with the spec's title that sends the reader to a browser", async () => {
		mockAnswers.photos = { kind: "ok", spec: { title: "Photo Library API" } };
		await render(<ApiExplorerCard id="photos" spec="./openapi.yaml" />, { wrapper });
		expect(await screen.findByText("Photo Library API")).toBeOnTheScreen();
		expect(
			screen.getByText("Open this document in a browser to explore the API"),
		).toBeOnTheScreen();
	});

	it("still sends the reader to a browser when the spec cannot be read", async () => {
		await render(<ApiExplorerCard id="missing" spec="./nope.yaml" />, { wrapper });
		expect(screen.getByText("API")).toBeOnTheScreen();
		expect(
			screen.getByText("Open this document in a browser to explore the API"),
		).toBeOnTheScreen();
	});
});
