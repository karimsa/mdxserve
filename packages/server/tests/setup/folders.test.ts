import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { findFolderCandidates, resolveDirectory } from "../../src/setup/folders.js";

/** A resolver over a fixed set of directories, mapping each to itself or to a link target. */
function fakeDirs(dirs: Record<string, string>) {
	return (dir: string) => dirs[dir];
}

const home = "/home/me";
const cwd = "/work/project";

describe("findFolderCandidates", () => {
	it("offers ./docs, then Claude Code's plans, then Codex's plans, when each exists", () => {
		const candidates = findFolderCandidates({
			cwd,
			home,
			servedRoots: [],
			resolveDirectory: fakeDirs({
				"/home/me/.codex/plans": "/home/me/.codex/plans",
				"/work/project/docs": "/work/project/docs",
				"/home/me/.claude/plans": "/home/me/.claude/plans",
			}),
		});
		expect(candidates).toEqual([
			{ dir: "/work/project/docs", reason: "docs in the current folder" },
			{ dir: "/home/me/.claude/plans", reason: "Claude Code plans" },
			{ dir: "/home/me/.codex/plans", reason: "Codex plans" },
		]);
	});

	it("leaves out folders that are missing or already served, directly or inside a root", () => {
		const candidates = findFolderCandidates({
			cwd,
			home,
			servedRoots: ["/work/project/docs", "/home/me/.codex"],
			resolveDirectory: fakeDirs({
				"/work/project/docs": "/work/project/docs",
				"/home/me/.codex/plans": "/home/me/.codex/plans",
			}),
		});
		expect(candidates).toEqual([]);
	});

	it("does not treat a sibling with a common prefix as inside a root", () => {
		const candidates = findFolderCandidates({
			cwd,
			home,
			servedRoots: ["/home/me/.claude/plan"],
			resolveDirectory: fakeDirs({ "/home/me/.claude/plans": "/home/me/.claude/plans" }),
		});
		expect(candidates.map((candidate) => candidate.dir)).toEqual(["/home/me/.claude/plans"]);
	});

	it("offers a folder reached through a link once, by its real path", () => {
		const candidates = findFolderCandidates({
			cwd: "/home/me/.claude",
			home,
			servedRoots: [],
			resolveDirectory: fakeDirs({
				"/home/me/.claude/docs": "/home/me/.claude/plans",
				"/home/me/.claude/plans": "/home/me/.claude/plans",
			}),
		});
		expect(candidates).toEqual([
			{ dir: "/home/me/.claude/plans", reason: "docs in the current folder" },
		]);
	});
});

describe("resolveDirectory", () => {
	let tmp: string | undefined;
	afterEach(async () => {
		if (tmp) await fs.rm(tmp, { recursive: true, force: true });
		tmp = undefined;
	});

	it("answers a directory's real path, and nothing for a file or a missing path", async () => {
		tmp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "mdxserve-folders-")));
		await fs.mkdir(path.join(tmp, "docs"));
		await fs.writeFile(path.join(tmp, "file.md"), "x");
		await fs.symlink(path.join(tmp, "docs"), path.join(tmp, "link"));
		expect(resolveDirectory(path.join(tmp, "docs"))).toBe(path.join(tmp, "docs"));
		expect(resolveDirectory(path.join(tmp, "link"))).toBe(path.join(tmp, "docs"));
		expect(resolveDirectory(path.join(tmp, "file.md"))).toBeUndefined();
		expect(resolveDirectory(path.join(tmp, "missing"))).toBeUndefined();
	});
});
