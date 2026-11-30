import fsp from "node:fs/promises";
import path from "node:path";
import type { RootInfo } from "./root-info.js";

/** What a root's git checkout is on: a branch, or a detached HEAD's short commit. */
export type GitBranch = { kind: "branch"; name: string } | { kind: "detached"; commit: string };

/** A mounted root as `listRoots` reports it. */
export interface ListedRoot extends RootInfo {
	/** Absent when the root is in no git repository, or its HEAD cannot be read. */
	gitBranch?: GitBranch;
}

/** What is at a path, as far as finding a repository needs to know. */
type GitEntry =
	| { kind: "text"; text: string }
	| { kind: "directory" }
	| { kind: "missing" }
	| { kind: "unreadable" };

/** The filesystem `readGitBranch` reads through; tests pass a fake one. */
export interface GitFiles {
	read(filePath: string): Promise<GitEntry>;
}

/** `.git` and `HEAD` are a line or two; anything bigger is not one we should parse. */
const MAX_GIT_FILE_BYTES = 4096;

const nodeGitFiles: GitFiles = {
	async read(filePath) {
		try {
			const stat = await fsp.stat(filePath);
			if (stat.isDirectory()) return { kind: "directory" };
			if (!stat.isFile() || stat.size > MAX_GIT_FILE_BYTES) return { kind: "unreadable" };
			return { kind: "text", text: await fsp.readFile(filePath, "utf8") };
		} catch (error) {
			const code = (error as NodeJS.ErrnoException).code;
			return code === "ENOENT" || code === "ENOTDIR" ? { kind: "missing" } : { kind: "unreadable" };
		}
	},
};

const BRANCH_REF = /^ref:\s*refs\/heads\/(\S.*)$/;
const COMMIT = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i;
const GITDIR = /^gitdir:\s*(\S.*)$/;

/**
 * What a `HEAD` file says: `ref: refs/heads/<name>` is a branch, a bare object id is a
 * detached HEAD (its first 7 hex digits), anything else (another ref, garbage) is nothing.
 */
function parseHead(text: string): GitBranch | undefined {
	const line = text.trim();
	const branch = BRANCH_REF.exec(line);
	if (branch) return { kind: "branch", name: branch[1]!.trimEnd() };
	if (COMMIT.test(line)) return { kind: "detached", commit: line.slice(0, 7).toLowerCase() };
	return undefined;
}

async function readFromGitDir(dir: string, files: GitFiles): Promise<GitBranch | undefined> {
	let current = dir;
	for (;;) {
		const dotGit = path.join(current, ".git");
		const entry = await files.read(dotGit);
		if (entry.kind !== "missing") {
			// The nearest `.git` is the repository, as git itself decides; one that cannot be
			// read ends the search rather than reporting an outer repository's branch.
			let gitDir: string;
			if (entry.kind === "directory") gitDir = dotGit;
			else if (entry.kind === "text") {
				// A worktree or submodule: `.git` is a file naming the real git directory.
				const pointer = GITDIR.exec(entry.text.trim());
				if (!pointer) return undefined;
				gitDir = path.resolve(current, pointer[1]!.trimEnd());
			} else return undefined;
			const head = await files.read(path.join(gitDir, "HEAD"));
			return head.kind === "text" ? parseHead(head.text) : undefined;
		}
		const parent = path.dirname(current);
		if (parent === current) return undefined;
		current = parent;
	}
}

/**
 * The branch of the git repository containing `dir` (an absolute path), found by walking up
 * to the nearest `.git` and reading its `HEAD` directly, without running git. Never throws:
 * no repository, or one whose files cannot be read, is `undefined`.
 *
 * @internal Exported for its tests.
 */
export async function readGitBranch(
	dir: string,
	files: GitFiles = nodeGitFiles,
): Promise<GitBranch | undefined> {
	try {
		return await readFromGitDir(path.resolve(dir), files);
	} catch {
		return undefined;
	}
}

/**
 * Each root with the branch its folder is on, read afresh on every call: HEAD outside a root is
 * not watched, and it is two small reads.
 */
export async function withGitBranches(
	rootInfos: readonly RootInfo[],
	files: GitFiles = nodeGitFiles,
): Promise<ListedRoot[]> {
	return Promise.all(
		rootInfos.map(async (info) => {
			const gitBranch = await readGitBranch(info.dir, files);
			return gitBranch ? { ...info, gitBranch } : { ...info };
		}),
	);
}
