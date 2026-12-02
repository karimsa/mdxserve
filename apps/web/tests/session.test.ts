// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TRPCClientError } from "@trpc/client";

const refreshSession = vi.fn();
vi.mock("@mdxserve/client/api", () => ({
	createApiClient: () => ({ refreshSession: { mutate: refreshSession } }),
}));

beforeEach(() => {
	vi.useFakeTimers();
	vi.resetModules();
	refreshSession.mockReset();
	sessionStorage.clear();
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

const answer = { authTokenExpiresIn: 3600, refreshTokenExpiresIn: 80_000, tokens: null };

it("refreshes at 80% of the auth token's life, and again after each refresh", async () => {
	refreshSession.mockResolvedValue(answer);
	const { startBrowserSession } = await import("../src/auth/session");
	startBrowserSession({ authSecondsLeft: 1000, sessionSecondsLeft: 50_000 });
	await vi.advanceTimersByTimeAsync(799_000);
	expect(refreshSession).not.toHaveBeenCalled();
	await vi.advanceTimersByTimeAsync(1000);
	expect(refreshSession).toHaveBeenCalledTimes(1);
	await vi.advanceTimersByTimeAsync(3600 * 800);
	expect(refreshSession).toHaveBeenCalledTimes(2);
});

it("refreshes when the tab comes back into view with under 5 minutes left", async () => {
	refreshSession.mockResolvedValue(answer);
	const { startBrowserSession } = await import("../src/auth/session");
	startBrowserSession({ authSecondsLeft: 3600, sessionSecondsLeft: 50_000 });
	document.dispatchEvent(new Event("visibilitychange"));
	expect(refreshSession).not.toHaveBeenCalled();
	await vi.advanceTimersByTimeAsync((3600 - 200) * 1000 - 3600 * 800);
	vi.setSystemTime(Date.now() + 3600 * 800);
	document.dispatchEvent(new Event("visibilitychange"));
	expect(refreshSession).toHaveBeenCalled();
});

it("does nothing when the shell carries no auth token", async () => {
	const { startBrowserSession } = await import("../src/auth/session");
	startBrowserSession({ authSecondsLeft: null, sessionSecondsLeft: null });
	await vi.advanceTimersByTimeAsync(10 * 3600 * 1000);
	expect(refreshSession).not.toHaveBeenCalled();
});

it("reloads into the Pair again page when a refresh is refused", async () => {
	const reload = vi.fn();
	vi.stubGlobal("location", { ...location, reload });
	refreshSession.mockRejectedValue(
		TRPCClientError.from({
			error: { message: "ended", code: -32001, data: { code: "UNAUTHORIZED" } },
		} as never),
	);
	const { startBrowserSession, browserSession } = await import("../src/auth/session");
	startBrowserSession({ authSecondsLeft: 100, sessionSecondsLeft: 100 });
	expect(await browserSession.refresh()).toBe("unauthorized");
	expect(reload).toHaveBeenCalledTimes(1);
	expect(sessionStorage.getItem("mdxserve:session-ended")).toBeNull();
});

it("keeps the session when the server does not answer", async () => {
	const reload = vi.fn();
	vi.stubGlobal("location", { ...location, reload });
	refreshSession.mockRejectedValue(new TypeError("fetch failed"));
	const { startBrowserSession, browserSession } = await import("../src/auth/session");
	startBrowserSession({ authSecondsLeft: 100, sessionSecondsLeft: 100 });
	expect(await browserSession.refresh()).toBe("unreachable");
	expect(reload).not.toHaveBeenCalled();
});

it("tells Settings when the pairing ends, and updates it after a refresh", async () => {
	vi.setSystemTime(new Date("2026-11-28T12:00:00Z"));
	refreshSession.mockResolvedValue(answer);
	const { startBrowserSession, watchSessionEnd, browserSession } =
		await import("../src/auth/session");
	const seen: Array<number | undefined> = [];
	watchSessionEnd((endsAt) => seen.push(endsAt));
	startBrowserSession({ authSecondsLeft: 3600, sessionSecondsLeft: 600 });
	await browserSession.refresh();
	expect(seen).toEqual([
		undefined,
		Date.parse("2026-11-28T12:10:00Z"),
		Date.parse("2026-11-28T12:00:00Z") + 80_000_000,
	]);
});
