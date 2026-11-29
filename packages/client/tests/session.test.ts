import { describe, expect, it, vi } from "vitest";
import { createSession, type RefreshOutcome } from "../session";
import { createApiClient } from "../api";

function answer(status: number) {
	return new Response(JSON.stringify({ result: { data: { ok: status } } }), {
		status,
		headers: { "content-type": "application/json" },
	});
}

function setup(options: { outcome?: RefreshOutcome; header?: string; statuses?: number[] } = {}) {
	const statuses = [...(options.statuses ?? [401, 200])];
	const seen: Array<string | null> = [];
	const baseFetch = vi.fn(async (_input: Parameters<typeof fetch>[0], init?: RequestInit) => {
		seen.push(new Headers(init?.headers).get("authorization"));
		return answer(statuses.shift() ?? 200);
	}) as unknown as typeof fetch;
	let resolveRefresh: (outcome: RefreshOutcome) => void = () => {};
	const refresh = vi.fn(
		() =>
			new Promise<RefreshOutcome>((resolve) => {
				resolveRefresh = resolve;
				if (options.outcome) resolve(options.outcome);
			}),
	);
	const session = createSession({ authHeader: async () => options.header, refresh }, baseFetch);
	return {
		session,
		baseFetch,
		refresh,
		seen,
		finishRefresh: (outcome: RefreshOutcome) => resolveRefresh(outcome),
	};
}

describe("createSession", () => {
	it("refreshes once on a 401 and retries once", async () => {
		const { session, baseFetch, refresh } = setup({ outcome: "ok" });
		const response = await session.fetch("http://box/__mdxserve/trpc/getDocTree");
		expect(response.status).toBe(200);
		expect(refresh).toHaveBeenCalledTimes(1);
		expect(baseFetch).toHaveBeenCalledTimes(2);
	});

	it("shares one refresh between every request that got a 401", async () => {
		const { session, refresh, finishRefresh } = setup({ statuses: [401, 401, 401, 200, 200, 200] });
		const pending = [1, 2, 3].map(() => session.fetch("http://box/x"));
		await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
		finishRefresh("ok");
		const responses = await Promise.all(pending);
		expect(responses.map((response) => response.status)).toEqual([200, 200, 200]);
		expect(refresh).toHaveBeenCalledTimes(1);
	});

	it("does not retry twice: a 401 after a good refresh is returned", async () => {
		const { session, baseFetch } = setup({ outcome: "ok", statuses: [401, 401] });
		expect((await session.fetch("http://box/x")).status).toBe(401);
		expect(baseFetch).toHaveBeenCalledTimes(2);
	});

	it("moves to needs-pairing when the refresh is refused, and tells subscribers", async () => {
		const { session } = setup({ outcome: "unauthorized" });
		const states: string[] = [];
		session.subscribe((state) => states.push(state));
		expect((await session.fetch("http://box/x")).status).toBe(401);
		expect(session.state()).toBe("needs-pairing");
		expect(states).toEqual(["needs-pairing"]);
	});

	it("stays ok when the server could not be reached for the refresh", async () => {
		const { session } = setup({ outcome: "unreachable" });
		await session.fetch("http://box/x");
		expect(session.state()).toBe("ok");
		const failing = createSession(
			{ authHeader: async () => undefined, refresh: () => Promise.reject(new Error("offline")) },
			async () => answer(401),
		);
		expect(await failing.refresh()).toBe("unreachable");
	});

	it("sends the credential header when the transport has one, and none when it is a cookie", async () => {
		const withHeader = setup({ header: "Bearer abc", statuses: [200] });
		await withHeader.session.fetch("http://box/x", {
			headers: { "content-type": "application/json" },
		});
		expect(withHeader.seen).toEqual(["Bearer abc"]);
		const cookie = setup({ statuses: [200] });
		await cookie.session.fetch("http://box/x");
		expect(cookie.seen).toEqual([null]);
	});

	it("is the fetch a tRPC client sends through", async () => {
		const { session, refresh } = setup({ outcome: "ok", statuses: [401, 200] });
		const client = createApiClient("http://box", { fetch: session.fetch });
		await client.getServerInfo.query().catch(() => {});
		expect(refresh).toHaveBeenCalledTimes(1);
	});
});
