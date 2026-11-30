import { formatDistanceToNow } from "date-fns";
import type { GitBranch } from "@karimsa/mdxserve/src/roots/git-branch";

export function formatSize(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatModified(mtime: number): string {
	return formatDistanceToNow(mtime, { addSuffix: true });
}

/** "/Users/karim/foo" -> "~/foo" (best-effort; the client has no direct os.homedir()). */
export function shortenHome(dir: string): string {
	const match = dir.match(/^\/(?:Users|home)\/[^/]+/);
	return match ? `~${dir.slice(match[0].length)}` : dir;
}

/** How a root's git branch reads in a root list, and the glyph beside it. */
interface GitBranchLabel {
	/** The branch's name, or a detached HEAD's short commit. */
	text: string;
	icon: "git-branch" | "git-commit-horizontal";
	/** For a screen reader: "branch main", "detached at 9fceb02". */
	spoken: string;
}

export function gitBranchLabel(branch: GitBranch): GitBranchLabel {
	if (branch.kind === "detached") {
		return {
			text: branch.commit,
			icon: "git-commit-horizontal",
			spoken: `detached at ${branch.commit}`,
		};
	}
	return { text: branch.name, icon: "git-branch", spoken: `branch ${branch.name}` };
}
