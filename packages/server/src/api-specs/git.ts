import fsp from "node:fs/promises";
import { runProcess } from "../infra/process-runner.js";

/**
 * Reading a before spec at a git commit or ref (S13), through the bounded
 * process runner. Every call runs `git` in the folder of the document's root,
 * so only the repository that holds that root is ever read. Nothing here
 * changes a repository: `rev-parse` and `cat-file` only, with optional locks
 * and the fsmonitor hook off, and `--end-of-options` before anything the
 * author wrote, so a ref cannot be read as an option.
 */

/** Runs `git` with `args` in `cwd`. Rejects only when git could not be run at all (`code: "ENOENT"` when it is not installed). */
export type GitRunner = (
	args: string[],
	cwd: string,
	options?: { input?: string; maxBytes?: number },
) => Promise<{ code: number; stdout: string }>;

const GIT_TIMEOUT_MS = 10_000;

/** The runner a server uses: `git` on the `PATH`, ten seconds at most per call, its output bounded. */
export function processGitRunner(): GitRunner {
	return async (args, cwd, options = {}) => {
		const result = await runProcess("git", ["-c", "core.fsmonitor=false", ...args], {
			cwd,
			input: options.input,
			signal: new AbortController().signal,
			timeoutMs: GIT_TIMEOUT_MS,
			maxBytes: options.maxBytes,
			env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0", LC_ALL: "C" },
		});
		return { code: result.code, stdout: result.stdout };
	};
}

export type GitFailure = { kind: "failed"; message: string };

/** The top folder of the repository that holds `dir`. */
export async function repositoryOf(
	git: GitRunner,
	dir: string,
): Promise<{ kind: "ok"; top: string } | GitFailure> {
	let result;
	try {
		result = await git(["rev-parse", "--show-toplevel"], dir);
	} catch (error) {
		const missing = (error as NodeJS.ErrnoException).code === "ENOENT";
		return {
			kind: "failed",
			message: missing ? "git is not installed on the server's computer" : "git could not be run",
		};
	}
	const top = result.stdout.trim();
	if (result.code !== 0 || top === "")
		return { kind: "failed", message: "the document's root is not in a git repository" };
	return { kind: "ok", top: await fsp.realpath(top).catch(() => top) };
}

/** Whether `ref` may be handed to git: no option-like start, no control characters, a sane length. */
function plausibleRef(ref: string): boolean {
	// eslint-disable-next-line no-control-regex
	const control = /[\u0000-\u001f\u007f]/;
	return ref !== "" && ref.length <= 256 && !ref.startsWith("-") && !control.test(ref);
}

/** The commit `ref` names, as an object id, so what is read at it never changes. */
export async function commitOf(
	git: GitRunner,
	top: string,
	ref: string,
): Promise<{ kind: "ok"; commit: string } | GitFailure> {
	const noSuchRef: GitFailure = { kind: "failed", message: `there is no commit or ref "${ref}"` };
	if (!plausibleRef(ref)) return noSuchRef;
	try {
		const result = await git(
			["rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`],
			top,
		);
		const commit = result.stdout.trim();
		return result.code === 0 && /^[0-9a-f]{40,64}$/.test(commit)
			? { kind: "ok", commit }
			: noSuchRef;
	} catch {
		return { kind: "failed", message: "git could not be run" };
	}
}

export type BlobLookup =
	{ kind: "ok"; text: string } | { kind: "too-large"; size: number } | GitFailure;

/** The file at `relativePath` (from the repository's top, `/`-separated) in `commit`, when it is at most `maxBytes`. */
export async function readBlob(
	git: GitRunner,
	top: string,
	commit: string,
	relativePath: string,
	maxBytes: number,
): Promise<BlobLookup> {
	const noSuchPath: GitFailure = {
		kind: "failed",
		message: `there is no such file at ${commit.slice(0, 12)}`,
	};
	if (relativePath.includes("\n")) return noSuchPath;
	try {
		const check = await git(["cat-file", "--batch-check"], top, {
			input: `${commit}:${relativePath}\n`,
		});
		const [oid, type, size] = check.stdout.trim().split(" ");
		if (check.code !== 0 || type !== "blob" || !/^[0-9a-f]+$/.test(oid ?? "")) return noSuchPath;
		const bytes = Number(size);
		if (!(bytes <= maxBytes)) return { kind: "too-large", size: bytes };
		const blob = await git(["cat-file", "blob", oid], top, { maxBytes: maxBytes + 1024 });
		if (blob.code !== 0) return noSuchPath;
		return { kind: "ok", text: blob.stdout };
	} catch {
		return { kind: "failed", message: "git could not be run" };
	}
}
