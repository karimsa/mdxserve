import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
	discoverSkills,
	formatCommand,
	MCP_CLEANUPS,
	oxmgrHasEntry,
	oxmgrStartCommand,
	planSetup,
	skillsInstallCommand,
} from "../../src/setup/plan.js";

let tmp: string | undefined;
afterEach(async () => {
	if (tmp) await fs.rm(tmp, { recursive: true, force: true });
	tmp = undefined;
});

describe("discoverSkills", () => {
	it("ignores folders without SKILL.md, sorts, and tolerates a missing dir", async () => {
		tmp = await fs.mkdtemp(path.join(os.tmpdir(), "mdxserve-plan-"));
		for (const name of ["zeta", "alpha"]) {
			await fs.mkdir(path.join(tmp, name));
			await fs.writeFile(path.join(tmp, name, "SKILL.md"), "x");
		}
		await fs.mkdir(path.join(tmp, "empty"));
		await fs.writeFile(path.join(tmp, "loose.md"), "x");
		expect(discoverSkills(tmp)).toEqual(["alpha", "zeta"]);
		expect(discoverSkills(path.join(tmp, "missing"))).toEqual([]);
	});
});

describe("setup plan", () => {
	it("has the exact MCP cleanup argv", () => {
		expect(MCP_CLEANUPS).toEqual([
			{ client: "claude", args: ["mcp", "remove", "-s", "user", "mdxserve"] },
			{ client: "codex", args: ["mcp", "remove", "mdxserve"] },
		]);
	});

	it("passes only the source to an interactive skills install", () => {
		expect(skillsInstallCommand("/pkg/skills", true)).toEqual({
			command: "npx",
			args: ["-y", "skills", "add", "/pkg/skills"],
		});
	});

	it("answers the skills prompts with flags when not interactive", () => {
		expect(skillsInstallCommand("/pkg/skills", false)).toEqual({
			command: "npx",
			args: [
				"-y",
				"skills",
				"add",
				"/pkg/skills",
				"-g",
				"-a",
				"claude-code",
				"codex",
				"universal",
				"-s",
				"*",
				"-y",
			],
		});
	});

	it("plans skills first, then cleanups for available clients", () => {
		const steps = planSetup({
			skillsRoot: "/pkg/skills",
			hasSkills: true,
			available: new Set(["codex"]),
			interactive: true,
		});
		expect(steps.map((step) => step.command)).toEqual(["npx", "codex"]);
		expect(steps[0]).toMatchObject({ stdio: "terminal", ignoreFailure: false });
		expect(steps[1]).toMatchObject({ stdio: "captured", ignoreFailure: true });
	});

	it("plans nothing when there are no skills and no clients", () => {
		expect(
			planSetup({
				skillsRoot: "/x",
				hasSkills: false,
				available: new Set(),
				interactive: false,
			}),
		).toEqual([]);
	});
});

describe("oxmgr plan", () => {
	it("registers `mdxserve serve` as the skill documents, or restarts the existing entry", () => {
		expect(oxmgrStartCommand(false)).toEqual({
			command: "oxmgr",
			args: ["start", "--name", "mdxserve", "mdxserve serve"],
		});
		expect(oxmgrStartCommand(true)).toEqual({ command: "oxmgr", args: ["restart", "mdxserve"] });
	});

	it("formats a command as a user would type it", () => {
		const { command, args } = oxmgrStartCommand(false);
		expect(formatCommand(command, args)).toBe('oxmgr start --name mdxserve "mdxserve serve"');
	});

	it("reads whether `oxmgr list --json` has an mdxserve process", () => {
		expect(oxmgrHasEntry('[{"name":"other"},{"name":"mdxserve","status":"stopped"}]')).toBe(true);
		expect(oxmgrHasEntry('[{"name":"mdxserve-dev"}]')).toBe(false);
		expect(oxmgrHasEntry("[]")).toBe(false);
		expect(oxmgrHasEntry("not json")).toBeUndefined();
		expect(oxmgrHasEntry('{"name":"mdxserve"}')).toBeUndefined();
	});
});
