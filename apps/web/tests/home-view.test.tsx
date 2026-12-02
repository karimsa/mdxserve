// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Listed = {
	name: string;
	dir: string;
	gitBranch?: { kind: "branch"; name: string } | { kind: "detached"; commit: string };
};

const listed: { roots: Listed[] } = { roots: [] };

vi.mock("../src/api", () => ({
	trpc: {
		listRoots: {
			queryOptions: () => ({ queryKey: ["listRoots"], queryFn: async () => listed }),
		},
	},
}));

vi.mock("../src/router", () => ({ useListing: () => ({ roots: null }) }));

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	host = document.createElement("div");
	document.body.append(host);
	root = createRoot(host);
});

afterEach(() => {
	act(() => root.unmount());
	host.remove();
	vi.unstubAllGlobals();
});

async function renderHome(roots: Listed[]) {
	listed.roots = roots;
	const { HomeView } = await import("../src/HomeView");
	const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
	const route = {
		kind: "home" as const,
		roots: roots.map(({ name, dir }) => ({ name, dir })),
	};
	await act(async () =>
		root.render(
			<QueryClientProvider client={queryClient}>
				<HomeView route={route} />
			</QueryClientProvider>,
		),
	);
	await act(async () => {
		await new Promise((resolve) => setTimeout(resolve, 0));
	});
}

function rowFor(dir: string): HTMLAnchorElement {
	return host.querySelector(`a[href="${dir}/"]`)!;
}

describe("the home page's root list", () => {
	it("shows the branch each root is on after its path, a detached HEAD's commit, and nothing outside a repository", async () => {
		await renderHome([
			{
				name: "mdxserve",
				dir: "/Users/me/mdxserve",
				gitBranch: { kind: "branch", name: "main" },
			},
			{
				name: "root-git-branch",
				dir: "/Users/me/worktrees/root-git-branch",
				gitBranch: { kind: "branch", name: "feat/root-git-branch" },
			},
			{
				name: "release",
				dir: "/Users/me/worktrees/release",
				gitBranch: { kind: "detached", commit: "9fceb02" },
			},
			{ name: "notes", dir: "/Users/me/notes" },
		]);

		const worktree = rowFor("/Users/me/worktrees/root-git-branch");
		const branch = worktree.querySelector('[data-testid="home-root-branch"]')!;
		expect(branch.getAttribute("title")).toBe("branch feat/root-git-branch");
		expect(branch.textContent).toContain("feat/root-git-branch");
		// A badge in the branch's own colour (`branchTone`), and the neutral one when detached.
		expect(branch.getAttribute("data-tone")).toBe("green");
		expect(branch.innerHTML).toContain("text-status-ok-fg");
		expect(
			rowFor("/Users/me/mdxserve")
				.querySelector('[data-testid="home-root-branch"]')
				?.getAttribute("data-tone"),
		).toBe("amber");
		expect(worktree.textContent).toContain("~/worktrees/root-git-branch");

		const detached = rowFor("/Users/me/worktrees/release");
		expect(detached.querySelector('[data-testid="home-root-branch"]')?.getAttribute("title")).toBe(
			"detached at 9fceb02",
		);
		expect(detached.textContent).toContain("9fceb02");
		expect(
			detached.querySelector('[data-testid="home-root-branch"]')?.getAttribute("data-tone"),
		).toBe("neutral");

		expect(rowFor("/Users/me/notes").querySelector('[data-testid="home-root-branch"]')).toBeNull();
	});

	it("lists the roots without branches when the server sends none", async () => {
		await renderHome([{ name: "notes", dir: "/Users/me/notes" }]);
		expect(rowFor("/Users/me/notes").textContent).toContain("notes");
		expect(host.querySelector('[data-testid="home-root-branch"]')).toBeNull();
	});
});
