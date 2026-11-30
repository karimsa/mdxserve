import fs from "node:fs";
import path from "node:path";

/** Names of subdirectories of `skillsRoot` that contain a SKILL.md, sorted. */
export function discoverSkills(skillsRoot: string): string[] {
	let entries: fs.Dirent[];
	try {
		entries = fs.readdirSync(skillsRoot, { withFileTypes: true });
	} catch {
		return [];
	}
	return entries
		.filter(
			(entry) =>
				entry.isDirectory() && fs.existsSync(path.join(skillsRoot, entry.name, "SKILL.md")),
		)
		.map((entry) => entry.name)
		.sort();
}

/**
 * Interactively, `skills add` is told only where the skills are and asks the
 * user the rest itself (which skills, which agents, scope, install method).
 * Without a terminal to ask on, the flags answer those prompts as before: all
 * skills, globally, for Claude Code, Codex and `~/.agents/skills`.
 * `npx -y` only lets npx fetch the `skills` package without asking.
 * @internal Exported for its tests.
 */
export function skillsInstallCommand(
	skillsRoot: string,
	interactive: boolean,
): { command: "npx"; args: string[] } {
	const base = ["-y", "skills", "add", skillsRoot];
	if (interactive) return { command: "npx", args: base };
	return {
		command: "npx",
		args: [...base, "-g", "-a", "claude-code", "codex", "universal", "-s", "*", "-y"],
	};
}

export interface McpCleanup {
	client: "claude" | "codex";
	args: string[];
}

/** Removes the MCP registration that older mdxserve versions created. */
export const MCP_CLEANUPS: readonly McpCleanup[] = [
	{ client: "claude", args: ["mcp", "remove", "-s", "user", "mdxserve"] },
	{ client: "codex", args: ["mcp", "remove", "mdxserve"] },
];

export interface SetupStep {
	command: string;
	args: string[];
	stdio: "terminal" | "captured";
	ignoreFailure: boolean;
}

export function planSetup(options: {
	skillsRoot: string;
	hasSkills: boolean;
	available: ReadonlySet<string>;
	interactive: boolean;
}): SetupStep[] {
	const steps: SetupStep[] = [];
	if (options.hasSkills) {
		const { command, args } = skillsInstallCommand(options.skillsRoot, options.interactive);
		steps.push({ command, args, stdio: "terminal", ignoreFailure: false });
	}
	for (const cleanup of MCP_CLEANUPS) {
		if (!options.available.has(cleanup.client)) continue;
		steps.push({
			command: cleanup.client,
			args: [...cleanup.args],
			stdio: "captured",
			ignoreFailure: true,
		});
	}
	return steps;
}

/** The oxmgr process name the `mdxserve:run` skill documents. */
const OXMGR_NAME = "mdxserve";

/**
 * The simplest oxmgr command: restart the existing
 * `mdxserve` entry, or start one (`oxmgr start mdxserve` names it after the command, and
 * `mdxserve` with no verb runs `serve`).
 */
export function oxmgrStartCommand(hasEntry: boolean): { command: "oxmgr"; args: string[] } {
	return {
		command: "oxmgr",
		args: hasEntry ? ["restart", OXMGR_NAME] : ["start", OXMGR_NAME],
	};
}

/** The command as a user would type it in a shell. */
export function formatCommand(command: string, args: readonly string[]): string {
	return [command, ...args.map((arg) => (/\s/.test(arg) ? `"${arg}"` : arg))].join(" ");
}

/**
 * Whether `oxmgr list --json` output lists an `mdxserve` process, or
 * undefined when it is not the JSON array of processes it should be.
 */
export function oxmgrHasEntry(listJson: string): boolean | undefined {
	let parsed: unknown;
	try {
		parsed = JSON.parse(listJson);
	} catch {
		return undefined;
	}
	if (!Array.isArray(parsed)) return undefined;
	return parsed.some(
		(entry: unknown) =>
			typeof entry === "object" &&
			entry !== null &&
			(entry as { name?: unknown }).name === OXMGR_NAME,
	);
}
