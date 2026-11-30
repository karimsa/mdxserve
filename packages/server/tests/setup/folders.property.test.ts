import path from "node:path";
import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { findFolderCandidates } from "../../src/setup/folders.js";
import { isInside } from "../../src/roots/root-info.js";

const home = "/home/me";
const cwd = "/work/project";
const WANTED = [
	path.join(cwd, "docs"),
	path.join(home, ".claude", "plans"),
	path.join(home, ".codex", "plans"),
];
/** Roots that may cover a wanted folder: itself, a parent, a child, or a stranger. */
const ROOT_POOL = [
	...WANTED,
	cwd,
	home,
	path.join(home, ".claude"),
	path.join(cwd, "docs", "inner"),
	"/elsewhere",
];

describe("findFolderCandidates properties", () => {
	it("offers exactly the existing, unserved folders, in the fixed order", () => {
		fc.assert(
			fc.property(fc.subarray(WANTED), fc.subarray(ROOT_POOL), (existing, servedRoots) => {
				const resolveDirectory = (dir: string) => (existing.includes(dir) ? dir : undefined);
				const candidates = findFolderCandidates({ cwd, home, servedRoots, resolveDirectory });
				const dirs = candidates.map((candidate) => candidate.dir);
				const served = (dir: string) =>
					servedRoots.some((root) => root === dir || isInside(root, dir));
				expect(dirs).toEqual(WANTED.filter((dir) => existing.includes(dir) && !served(dir)));
				for (const dir of dirs) expect(existing).toContain(dir);
				for (const candidate of candidates) expect(candidate.reason).not.toBe("");
				// The order of the served roots never changes the answer.
				const reordered = findFolderCandidates({
					cwd,
					home,
					servedRoots: [...servedRoots].reverse(),
					resolveDirectory,
				});
				expect(reordered).toEqual(candidates);
			}),
			{ numRuns: 200 },
		);
	});

	it("never offers the same folder twice, even when wanted paths resolve to one", () => {
		fc.assert(
			fc.property(
				fc.array(fc.constantFrom(...WANTED), { minLength: 3, maxLength: 3 }),
				(targets) => {
					const resolveDirectory = (dir: string) => {
						const index = WANTED.indexOf(dir);
						return index === -1 ? undefined : targets[index];
					};
					const dirs = findFolderCandidates({ cwd, home, servedRoots: [], resolveDirectory }).map(
						(candidate) => candidate.dir,
					);
					expect(new Set(dirs).size).toBe(dirs.length);
					expect(new Set(dirs)).toEqual(new Set(targets));
				},
			),
			{ numRuns: 100 },
		);
	});
});
