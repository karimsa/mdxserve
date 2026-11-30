import { describe, expect, it } from "vitest";
import { gitBranchLabel } from "../format";

describe("gitBranchLabel", () => {
	it("shows a branch by its name with the branch glyph", () => {
		expect(gitBranchLabel({ kind: "branch", name: "feat/root-git-branch" })).toEqual({
			text: "feat/root-git-branch",
			icon: "git-branch",
			spoken: "branch feat/root-git-branch",
		});
	});

	it("shows a detached HEAD by its short commit with the commit glyph", () => {
		expect(gitBranchLabel({ kind: "detached", commit: "9fceb02" })).toEqual({
			text: "9fceb02",
			icon: "git-commit-horizontal",
			spoken: "detached at 9fceb02",
		});
	});
});
