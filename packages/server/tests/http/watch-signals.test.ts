import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	isWatchIgnored,
	SIGNAL_DEBOUNCE_MS,
	signalFileChanges,
	type FileWatcher,
} from "../../src/http/watch-signals.js";

type Event = Parameters<FileWatcher["on"]>[0];

function setup(specDocuments?: (changedPath: string) => string[]) {
	const listeners = new Map<Event, Array<(changedPath: string) => void>>();
	const watcher: FileWatcher = {
		on(event, listener) {
			listeners.set(event, [...(listeners.get(event) ?? []), listener]);
		},
	};
	const liveUpdates = { docChanged: vi.fn(), listingChanged: vi.fn() };
	const stop = signalFileChanges(
		watcher,
		() => [{ name: "docs", dir: "/r" }],
		liveUpdates,
		specDocuments,
	);
	const fire = (event: Event, changedPath: string) => {
		for (const listener of listeners.get(event) ?? []) listener(changedPath);
	};
	return { liveUpdates, stop, fire };
}

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
});

describe("signalFileChanges", () => {
	it("signals each changed doc's room once per burst", () => {
		const { liveUpdates, fire } = setup();
		fire("change", "/r/a.md");
		fire("change", "/r/a.md");
		fire("change", "/r/sub/b.mdx");
		expect(liveUpdates.docChanged).not.toHaveBeenCalled();
		vi.advanceTimersByTime(SIGNAL_DEBOUNCE_MS);
		expect(liveUpdates.docChanged.mock.calls).toEqual([["/r/a.md"], ["/r/sub/b.mdx"]]);
	});

	it("ignores changes outside the roots, to hidden paths, and to non-docs", () => {
		const { liveUpdates, fire } = setup();
		fire("change", "/elsewhere/a.md");
		fire("change", "/r/.hidden/a.md");
		fire("change", "/r/image.png");
		fire("add", "/elsewhere/a.md");
		fire("add", "/r/.hidden");
		vi.advanceTimersByTime(SIGNAL_DEBOUNCE_MS);
		expect(liveUpdates.docChanged).not.toHaveBeenCalled();
		expect(liveUpdates.listingChanged).not.toHaveBeenCalled();
	});

	it("signals one listing change for a burst of adds and removals", () => {
		const { liveUpdates, fire } = setup();
		fire("add", "/r/a.md");
		fire("unlink", "/r/b.md");
		fire("addDir", "/r/sub");
		fire("unlinkDir", "/r/old");
		vi.advanceTimersByTime(SIGNAL_DEBOUNCE_MS);
		expect(liveUpdates.listingChanged).toHaveBeenCalledTimes(1);
		fire("add", "/r/c.md");
		vi.advanceTimersByTime(SIGNAL_DEBOUNCE_MS);
		expect(liveUpdates.listingChanged).toHaveBeenCalledTimes(2);
	});

	it("signals the rooms of the documents that name a changed, added or removed spec file (S25)", () => {
		const naming: Record<string, string[]> = {
			"/r/openapi.yaml": ["/r/a.md", "/r/b.md"],
			"/r/common.json": ["/r/a.md"],
		};
		const { liveUpdates, fire } = setup((changedPath) => naming[changedPath] ?? []);
		fire("change", "/r/openapi.yaml");
		fire("unlink", "/r/common.json");
		fire("add", "/r/common.json");
		fire("change", "/r/other.yaml");
		vi.advanceTimersByTime(SIGNAL_DEBOUNCE_MS);
		expect(liveUpdates.docChanged.mock.calls).toEqual([["/r/a.md"], ["/r/b.md"]]);
	});

	it("drops pending signals when stopped", () => {
		const { liveUpdates, stop, fire } = setup();
		fire("change", "/r/a.md");
		fire("add", "/r/b.md");
		stop();
		vi.advanceTimersByTime(SIGNAL_DEBOUNCE_MS);
		expect(liveUpdates.docChanged).not.toHaveBeenCalled();
		expect(liveUpdates.listingChanged).not.toHaveBeenCalled();
	});
});

describe("isWatchIgnored", () => {
	const roots = [{ name: "docs", dir: "/work/build/docs" }];

	it("skips hidden, dependency, build and git trees below a root, and save temp files", () => {
		for (const ignored of [
			"/work/build/docs/node_modules",
			"/work/build/docs/a/node_modules/pkg/index.js",
			"/work/build/docs/.git/HEAD",
			"/work/build/docs/site/dist/app.js",
			"/work/build/docs/.venv/bin/python",
			"/work/build/docs/.guide.md.mdxserve-tmp",
			"/work/build/docs/.github/logo.png",
			"/work/build/docs/.claude/worktrees/agent-1/README.md",
			"/work/build/docs/.claude/worktrees/agent-1/guide.mdx",
			"/work/build/docs/notes/.draft.md",
		]) {
			expect(isWatchIgnored(roots, ignored)).toBe(true);
		}
	});

	it("watches the root itself and its documents, even under a folder named like an ignored one", () => {
		for (const watched of [
			"/work/build/docs",
			"/work/build/docs/guide.md",
			"/work/build/docs/img/shot.png",
			"/elsewhere/node_modules",
		]) {
			expect(isWatchIgnored(roots, watched)).toBe(false);
		}
	});

	it("watches a root that itself sits in a hidden folder", () => {
		const hiddenRoots = [{ name: "plans", dir: "/home/.codex/plans" }];
		expect(isWatchIgnored(hiddenRoots, "/home/.codex/plans")).toBe(false);
		expect(isWatchIgnored(hiddenRoots, "/home/.codex/plans/a.md")).toBe(false);
		expect(isWatchIgnored(hiddenRoots, "/home/.codex/plans/.cache/a.md")).toBe(true);
	});

	it("watches a root nested in another root's hidden folder, in either order", () => {
		const outer = { name: "home", dir: "/home" };
		const inner = { name: "plans", dir: "/home/.codex/plans" };
		for (const nested of [
			[outer, inner],
			[inner, outer],
		]) {
			expect(isWatchIgnored(nested, "/home/.codex/plans")).toBe(false);
			expect(isWatchIgnored(nested, "/home/.codex/plans/a.md")).toBe(false);
			expect(isWatchIgnored(nested, "/home/.codex/plans/.cache/a.md")).toBe(true);
			expect(isWatchIgnored(nested, "/home/.codex/config.toml")).toBe(true);
			expect(isWatchIgnored(nested, "/home/.claude/worktrees/a/README.md")).toBe(true);
			expect(isWatchIgnored(nested, "/home/notes/a.md")).toBe(false);
		}
	});
});
