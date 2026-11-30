import fs from "node:fs";
import path from "node:path";
import { isInside } from "../roots/root-info.js";

export interface FolderCandidate {
	/** Absolute real path of the folder. */
	dir: string;
	/** Why setup offers it, for the prompt ("Claude Code plans"). */
	reason: string;
}

/** The real path of `dir` when it is a directory, else undefined. Never throws. */
export type DirectoryResolver = (dir: string) => string | undefined;

export const resolveDirectory: DirectoryResolver = (dir) => {
	try {
		const real = fs.realpathSync(dir);
		return fs.statSync(real).isDirectory() ? real : undefined;
	} catch {
		return undefined;
	}
};

/**
 * Folders on this machine that setup offers to serve, in a fixed order: the
 * working directory's `docs`, then Claude Code's and Codex's plans. Only those
 * that exist as directories, and none already served (equal to, or inside, a
 * served root). A folder reached twice (a symlink) is offered once.
 */
export function findFolderCandidates(options: {
	cwd: string;
	home: string;
	servedRoots: readonly string[];
	resolveDirectory: DirectoryResolver;
}): FolderCandidate[] {
	const wanted = [
		{ dir: path.resolve(options.cwd, "docs"), reason: "docs in the current folder" },
		{ dir: path.join(options.home, ".claude", "plans"), reason: "Claude Code plans" },
		{ dir: path.join(options.home, ".codex", "plans"), reason: "Codex plans" },
	];
	const candidates: FolderCandidate[] = [];
	for (const { dir, reason } of wanted) {
		const real = options.resolveDirectory(dir);
		if (real === undefined) continue;
		if (candidates.some((candidate) => candidate.dir === real)) continue;
		const served = options.servedRoots.some((root) => root === real || isInside(root, real));
		if (!served) candidates.push({ dir: real, reason });
	}
	return candidates;
}
