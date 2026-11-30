import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { branchTone, gitBranchLabel } from "../format";

const TONES = ["teal", "blue", "amber", "violet", "green"];

describe("gitBranchLabel", () => {
	it("shows a branch by its name with the branch glyph, in its own colour", () => {
		expect(gitBranchLabel({ kind: "branch", name: "feat/root-git-branch" })).toEqual({
			text: "feat/root-git-branch",
			icon: "git-branch",
			tone: branchTone("feat/root-git-branch"),
			spoken: "branch feat/root-git-branch",
		});
	});

	it("shows a detached HEAD by its short commit with the commit glyph, in the neutral colour", () => {
		expect(gitBranchLabel({ kind: "detached", commit: "9fceb02" })).toEqual({
			text: "9fceb02",
			icon: "git-commit-horizontal",
			tone: "neutral",
			spoken: "detached at 9fceb02",
		});
	});
});

describe("branchTone", () => {
	it("gives fixed colours, the same on every device and in both clients", () => {
		// Pinned: changing the hash recolours every reader's branches.
		expect(branchTone("main")).toBe("amber");
		expect(branchTone("feat/root-git-branch")).toBe("green");
		expect(branchTone("fix/misc-bugs")).toBe("green");
		expect(branchTone("tmp/device-build")).toBe("blue");
		expect(branchTone("")).toBe(branchTone(""));
	});

	it("always picks one of the palette's tones, never the detached HEAD's neutral, and is a function of the name", () => {
		fc.assert(
			fc.property(fc.string({ unit: "grapheme" }), (name) => {
				const tone = branchTone(name);
				expect(TONES).toContain(tone);
				expect(branchTone(`${name}`)).toBe(tone);
			}),
		);
	});

	it("spreads branch names over every tone", () => {
		const counts = new Map<string, number>();
		for (let index = 0; index < 1000; index++) {
			const tone = branchTone(`feat/branch-${index}`);
			counts.set(tone, (counts.get(tone) ?? 0) + 1);
		}
		expect([...counts.keys()].sort()).toEqual([...TONES].sort());
		for (const count of counts.values()) expect(count).toBeGreaterThan(120);
	});
});
