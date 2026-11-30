import path from "node:path";
import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { readGitBranch, type GitFiles } from "../../src/roots/git-branch.js";

type Entry = Awaited<ReturnType<GitFiles["read"]>>;

/** A fake filesystem: every path not in `entries` is missing; `throws` makes a read throw. */
function fakeFiles(entries: Map<string, Entry | "throws">): GitFiles {
	return {
		async read(filePath) {
			const entry = entries.get(filePath);
			if (entry === "throws") throw new Error("boom");
			return entry ?? { kind: "missing" };
		},
	};
}

const segmentArb = fc.stringMatching(/^[a-z][a-z0-9-]{0,7}$/);
/** An absolute folder, one to five segments deep. */
const dirArb = fc
	.array(segmentArb, { minLength: 1, maxLength: 5 })
	.map((segments) => `/${segments.join("/")}`);
/** A plausible branch name: segments joined by `/`. */
const branchArb = fc
	.array(fc.stringMatching(/^[A-Za-z0-9._-]{1,12}$/), { minLength: 1, maxLength: 3 })
	.map((segments) => segments.join("/"));
const commitArb = fc.stringMatching(/^[0-9a-f]{40}$/);

/** The ancestors of `dir`, itself first. */
function ancestors(dir: string): string[] {
	const list = [dir];
	while (path.dirname(list.at(-1)!) !== list.at(-1)) list.push(path.dirname(list.at(-1)!));
	return list;
}

const entryArb: fc.Arbitrary<Entry | "throws"> = fc.oneof(
	fc.record({ kind: fc.constant("text" as const), text: fc.string({ maxLength: 80 }) }),
	fc.record({
		kind: fc.constant("text" as const),
		text: fc.oneof(
			branchArb.map((name) => `ref: refs/heads/${name}\n`),
			commitArb.map((commit) => `${commit}\n`),
			dirArb.map((dir) => `gitdir: ${dir}\n`),
		),
	}),
	fc.constant({ kind: "directory" as const }),
	fc.constant({ kind: "unreadable" as const }),
	fc.constant("throws" as const),
);

describe("readGitBranch guarantees", () => {
	it("never throws, and answers a branch, a 7-digit detached commit or nothing", async () => {
		await fc.assert(
			fc.asyncProperty(
				dirArb,
				fc.array(fc.tuple(dirArb, entryArb), { maxLength: 12 }),
				async (dir, pairs) => {
					const entries = new Map<string, Entry | "throws">();
					for (const [where, entry] of pairs) {
						entries.set(where, entry);
						entries.set(path.join(where, ".git"), entry);
						entries.set(path.join(where, ".git", "HEAD"), entry);
					}
					const answer = await readGitBranch(dir, fakeFiles(entries));
					if (answer === undefined) return;
					if (answer.kind === "branch") expect(answer.name.length).toBeGreaterThan(0);
					else expect(answer.commit).toMatch(/^[0-9a-f]{7}$/);
				},
			),
		);
	});

	it("finds a repository's branch from any folder beneath it", async () => {
		await fc.assert(
			fc.asyncProperty(dirArb, dirArb, branchArb, async (repo, below, branch) => {
				const dir = path.join(repo, below);
				const files = fakeFiles(
					new Map<string, Entry>([
						[path.join(repo, ".git"), { kind: "directory" }],
						[
							path.join(repo, ".git", "HEAD"),
							{ kind: "text", text: `ref: refs/heads/${branch}\n` },
						],
					]),
				);
				expect(await readGitBranch(dir, files)).toEqual({ kind: "branch", name: branch });
			}),
		);
	});

	it("follows a worktree's or submodule's `.git` file to its own HEAD", async () => {
		await fc.assert(
			fc.asyncProperty(
				dirArb,
				dirArb,
				branchArb,
				fc.boolean(),
				async (worktree, gitDir, branch, relative) => {
					const pointer = relative ? path.relative(worktree, gitDir) || "." : gitDir;
					const files = fakeFiles(
						new Map<string, Entry>([
							[path.join(worktree, ".git"), { kind: "text", text: `gitdir: ${pointer}\n` }],
							[path.join(gitDir, "HEAD"), { kind: "text", text: `ref: refs/heads/${branch}\n` }],
						]),
					);
					expect(await readGitBranch(worktree, files)).toEqual({ kind: "branch", name: branch });
				},
			),
		);
	});

	it("reports a detached HEAD as its commit's first 7 hex digits", async () => {
		await fc.assert(
			fc.asyncProperty(dirArb, commitArb, async (repo, commit) => {
				const files = fakeFiles(
					new Map<string, Entry>([
						[path.join(repo, ".git"), { kind: "directory" }],
						[path.join(repo, ".git", "HEAD"), { kind: "text", text: `${commit}\n` }],
					]),
				);
				expect(await readGitBranch(repo, files)).toEqual({
					kind: "detached",
					commit: commit.slice(0, 7),
				});
			}),
		);
	});

	it("the nearest `.git` wins, even when an outer repository has a branch", async () => {
		await fc.assert(
			fc.asyncProperty(
				dirArb,
				segmentArb,
				branchArb,
				branchArb,
				async (outer, innerName, outerBranch, innerBranch) => {
					const inner = path.join(outer, innerName);
					const files = fakeFiles(
						new Map<string, Entry>([
							[path.join(outer, ".git"), { kind: "directory" }],
							[
								path.join(outer, ".git", "HEAD"),
								{ kind: "text", text: `ref: refs/heads/${outerBranch}` },
							],
							[path.join(inner, ".git"), { kind: "directory" }],
							[
								path.join(inner, ".git", "HEAD"),
								{ kind: "text", text: `ref: refs/heads/${innerBranch}` },
							],
						]),
					);
					expect(await readGitBranch(inner, files)).toEqual({ kind: "branch", name: innerBranch });
					expect(await readGitBranch(outer, files)).toEqual({ kind: "branch", name: outerBranch });
				},
			),
		);
	});

	it("is nothing when no ancestor has a `.git`", async () => {
		await fc.assert(
			fc.asyncProperty(dirArb, async (dir) => {
				expect(await readGitBranch(dir, fakeFiles(new Map()))).toBeUndefined();
			}),
		);
	});

	it("is nothing when the nearest `.git` or its HEAD cannot be read, never an outer repository's branch", async () => {
		await fc.assert(
			fc.asyncProperty(
				dirArb,
				segmentArb,
				branchArb,
				fc.constantFrom<"dot-git" | "head">("dot-git", "head"),
				fc.constantFrom<Entry | "throws">({ kind: "unreadable" }, "throws"),
				async (outer, innerName, branch, which, broken) => {
					const inner = path.join(outer, innerName);
					const entries = new Map<string, Entry | "throws">([
						[path.join(outer, ".git"), { kind: "directory" }],
						[path.join(outer, ".git", "HEAD"), { kind: "text", text: `ref: refs/heads/${branch}` }],
						[path.join(inner, ".git"), which === "dot-git" ? broken : { kind: "directory" }],
					]);
					if (which === "head") entries.set(path.join(inner, ".git", "HEAD"), broken);
					expect(await readGitBranch(inner, fakeFiles(entries))).toBeUndefined();
				},
			),
		);
	});

	it("walks every ancestor up to the filesystem root and no further", async () => {
		await fc.assert(
			fc.asyncProperty(dirArb, async (dir) => {
				const asked: string[] = [];
				await readGitBranch(dir, {
					async read(filePath) {
						asked.push(filePath);
						return { kind: "missing" };
					},
				});
				expect(asked).toEqual(ancestors(dir).map((ancestor) => path.join(ancestor, ".git")));
			}),
		);
	});
});
