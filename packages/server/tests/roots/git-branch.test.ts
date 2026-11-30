import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readGitBranch, withGitBranches } from "../../src/roots/git-branch.js";

const made: string[] = [];

afterEach(async () => {
	while (made.length > 0) {
		const dir = made.pop();
		if (!dir) continue;
		await fs.chmod(dir, 0o700).catch(() => {});
		await fs.rm(dir, { recursive: true, force: true });
	}
});

async function tmpDir(): Promise<string> {
	const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "mdxserve-git-branch-")));
	made.push(dir);
	return dir;
}

/** A repository at `dir` whose HEAD says `head`; returns its `.git` directory. */
async function repoAt(dir: string, head: string): Promise<string> {
	const gitDir = path.join(dir, ".git");
	await fs.mkdir(gitDir, { recursive: true });
	await fs.writeFile(path.join(gitDir, "HEAD"), head);
	return gitDir;
}

describe("readGitBranch on the real filesystem", () => {
	it("reads the branch of the repository a nested folder is in", async () => {
		const repo = await tmpDir();
		await repoAt(repo, "ref: refs/heads/feat/root-git-branch\n");
		const nested = path.join(repo, "docs", "plans");
		await fs.mkdir(nested, { recursive: true });
		expect(await readGitBranch(nested)).toEqual({ kind: "branch", name: "feat/root-git-branch" });
	});

	it("follows a worktree's `.git` file, relative or absolute", async () => {
		const repo = await tmpDir();
		const gitDir = await repoAt(repo, "ref: refs/heads/main\n");
		const worktreeGitDir = path.join(gitDir, "worktrees", "other");
		await fs.mkdir(worktreeGitDir, { recursive: true });
		await fs.writeFile(path.join(worktreeGitDir, "HEAD"), "ref: refs/heads/other\n");

		const absolute = await tmpDir();
		await fs.writeFile(path.join(absolute, ".git"), `gitdir: ${worktreeGitDir}\n`);
		expect(await readGitBranch(absolute)).toEqual({ kind: "branch", name: "other" });

		const relative = path.join(repo, "sub");
		await fs.mkdir(relative);
		await fs.writeFile(path.join(relative, ".git"), "gitdir: ../.git/worktrees/other\n");
		expect(await readGitBranch(relative)).toEqual({ kind: "branch", name: "other" });
	});

	it("gives a detached HEAD's short commit", async () => {
		const repo = await tmpDir();
		await repoAt(repo, "9fceb02d0ae598e95dc970b74767f19372d61af8\n");
		expect(await readGitBranch(repo)).toEqual({ kind: "detached", commit: "9fceb02" });
	});

	it("is nothing outside a repository, for a HEAD it cannot parse, or one it cannot read", async () => {
		const plain = await tmpDir();
		expect(await readGitBranch(plain)).toBeUndefined();

		const odd = await tmpDir();
		await repoAt(odd, "ref: refs/remotes/origin/main\n");
		expect(await readGitBranch(odd)).toBeUndefined();

		const huge = await tmpDir();
		await repoAt(huge, `ref: refs/heads/${"x".repeat(8000)}\n`);
		expect(await readGitBranch(huge)).toBeUndefined();

		const broken = await tmpDir();
		await fs.writeFile(path.join(broken, ".git"), "not a pointer\n");
		expect(await readGitBranch(broken)).toBeUndefined();

		const locked = await tmpDir();
		const lockedGitDir = await repoAt(locked, "ref: refs/heads/main\n");
		await fs.chmod(lockedGitDir, 0o000);
		made.push(lockedGitDir);
		expect(await readGitBranch(locked)).toBeUndefined();
	});
});

describe("withGitBranches", () => {
	it("adds a branch only to the roots in a repository, keeping their order", async () => {
		const repo = await tmpDir();
		await repoAt(repo, "ref: refs/heads/main\n");
		const plain = await tmpDir();
		const listed = await withGitBranches([
			{ name: "plain", dir: plain },
			{ name: "repo", dir: repo },
		]);
		expect(listed).toEqual([
			{ name: "plain", dir: plain },
			{ name: "repo", dir: repo, gitBranch: { kind: "branch", name: "main" } },
		]);
		expect(listed[0]).not.toHaveProperty("gitBranch");
	});
});
