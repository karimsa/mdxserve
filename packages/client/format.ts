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

/**
 * The badge colours a branch can get: the chart hues (`--chart-1`…`--chart-5`) as their soft
 * badge tints, red left out so a branch never reads as an error. `neutral` is a detached HEAD's.
 */
const BRANCH_TONES = ["teal", "blue", "amber", "violet", "green"] as const;

type BranchTone = (typeof BRANCH_TONES)[number] | "neutral";

/**
 * The same colour for the same branch name on every device and in both clients: a 32-bit
 * FNV-1a hash of the name's UTF-16 code units, mixed with MurmurHash3's finalizer (FNV's low
 * bits alone spread poorly over a handful of tones), picks one of `BRANCH_TONES`.
 *
 * @internal Exported for its tests.
 */
export function branchTone(name: string): BranchTone {
	let hash = 0x811c9dc5;
	for (let index = 0; index < name.length; index++) {
		hash ^= name.charCodeAt(index);
		hash = Math.imul(hash, 0x01000193) >>> 0;
	}
	hash ^= hash >>> 16;
	hash = Math.imul(hash, 0x85ebca6b) >>> 0;
	hash ^= hash >>> 13;
	hash = Math.imul(hash, 0xc2b2ae35) >>> 0;
	hash = (hash ^ (hash >>> 16)) >>> 0;
	return BRANCH_TONES[hash % BRANCH_TONES.length]!;
}

/** How a root's git branch reads in a root list, and the glyph and colour of its badge. */
interface GitBranchLabel {
	/** The branch's name, or a detached HEAD's short commit. */
	text: string;
	icon: "git-branch" | "git-commit-horizontal";
	tone: BranchTone;
	/** For a screen reader: "branch main", "detached at 9fceb02". */
	spoken: string;
}

export function gitBranchLabel(branch: GitBranch): GitBranchLabel {
	if (branch.kind === "detached") {
		return {
			text: branch.commit,
			icon: "git-commit-horizontal",
			tone: "neutral",
			spoken: `detached at ${branch.commit}`,
		};
	}
	return {
		text: branch.name,
		icon: "git-branch",
		tone: branchTone(branch.name),
		spoken: `branch ${branch.name}`,
	};
}
