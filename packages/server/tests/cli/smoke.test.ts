import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../..");
// `serve` reads the config before it starts: never the real one.
const home = fs.mkdtempSync(path.join(os.tmpdir(), "mdxserve-smoke-"));
const env = { ...process.env, MDXSERVE_HOME: home };
afterAll(() => fs.rmSync(home, { recursive: true, force: true }));

describe("mdxserve --help", () => {
	it("lists the agent-facing verbs", () => {
		const result = spawnSync(process.execPath, ["--import", "tsx", "src/index.ts", "--help"], {
			cwd: repoRoot,
			encoding: "utf8",
			timeout: 60_000,
		});
		expect(result.status).toBe(0);
		for (const verb of ["validate", "search", "docs", "roots", "setup", "config"]) {
			expect(result.stdout).toMatch(new RegExp(`^\\s+${verb}\\b`, "m"));
		}
		expect(result.stdout).not.toMatch(/^\s+mcp\b/m);
	}, 90_000);

	it("lists every command under a group heading", () => {
		const result = spawnSync(process.execPath, ["--import", "tsx", "src/index.ts", "--help"], {
			cwd: repoRoot,
			encoding: "utf8",
			timeout: 60_000,
		});
		expect(result.status).toBe(0);
		const headings = [...result.stdout.matchAll(/^(\S.*):$/gm)].map((match) => match[1]);
		expect(headings).toEqual([
			"Options",
			"Server",
			"Documents",
			"Paired devices",
			"Setup and maintenance",
			"Examples",
		]);
		// A command with no group falls under commander's own "Commands:" heading.
		expect(result.stdout).not.toMatch(/^Commands:$/m);
		// The examples close the help, each a command and a sentence.
		const examples = result.stdout.slice(result.stdout.indexOf("\nExamples:\n")).trim().split("\n");
		expect(examples.length).toBeGreaterThan(1);
		for (const example of examples.slice(1)) {
			expect(example).toMatch(/^ {2}mdxserve \S.* {2}[A-Z].*\.$/);
		}
	}, 90_000);

	it("puts the pairing verbs under devices, and keeps pair as a second name for devices pair", () => {
		const help = (...verbs: string[]) =>
			spawnSync(process.execPath, ["--import", "tsx", "src/index.ts", ...verbs, "--help"], {
				cwd: repoRoot,
				encoding: "utf8",
				timeout: 60_000,
			}).stdout;
		const devices = help("devices");
		for (const verb of ["pair", "list", "unpair", "rotate-key"]) {
			expect(devices).toMatch(new RegExp(`^\\s+${verb}\\b`, "m"));
		}
		// A group heading of the top level help does not reach a subcommand's.
		expect(devices).toMatch(/^Commands:$/m);
		const options = (text: string) => text.slice(text.indexOf("Options:"));
		expect(options(help("pair"))).toBe(options(help("devices", "pair")));
		const top = help();
		expect(top).not.toMatch(/^\s+(unpair|auth)\b/m);
	}, 90_000);

	it.each([
		[["unpair", "--all"], "mdxserve devices unpair --all"],
		[["unpair", "AAAAAAAAAAAAAAAA"], "mdxserve devices unpair AAAAAAAAAAAAAAAA"],
		[["auth", "rotate-key"], "mdxserve devices rotate-key"],
		[["auth"], "mdxserve devices rotate-key"],
	])(
		"refuses the moved command %j and names its new one",
		(args, command) => {
			const result = spawnSync(process.execPath, ["--import", "tsx", "src/index.ts", ...args], {
				cwd: repoRoot,
				encoding: "utf8",
				timeout: 60_000,
			});
			expect(result.status).toBe(1);
			expect(result.stdout).toBe("");
			expect(result.stderr.trim().endsWith(`Run: ${command}`)).toBe(true);
		},
		90_000,
	);
});

it("exposes permission mode and requires a root for default network access", () => {
	const help = spawnSync(process.execPath, ["--import", "tsx", "src/index.ts", "serve", "--help"], {
		cwd: repoRoot,
		encoding: "utf8",
		timeout: 60_000,
	});
	expect(help.status).toBe(0);
	expect(help.stdout).toContain("--permissions <mode>");
	expect(help.stdout).toContain("--no-advertise");
	expect(help.stdout).toContain("--allow-host <host>");

	const missingRoot = spawnSync(
		process.execPath,
		["--import", "tsx", "src/index.ts", "serve", "--host", "0.0.0.0"],
		{ cwd: repoRoot, env, encoding: "utf8", timeout: 60_000 },
	);
	expect(missingRoot.status).toBe(1);
	expect(missingRoot.stderr).toContain(
		"restricted permissions require exactly one explicit -w directory",
	);
}, 90_000);

it("rejects an unknown permission mode and full network access without opt-in", () => {
	for (const [argumentsList, expected] of [
		[["--permissions", "sandbox"], "invalid permission mode"],
		[["--host", "0.0.0.0", "--permissions", "full"], "--dangerous-allow-network"],
		[["--allow-host", "https://docs.example.com"], "invalid --allow-host"],
	] as const) {
		const result = spawnSync(
			process.execPath,
			["--import", "tsx", "src/index.ts", "serve", ...argumentsList],
			{ cwd: repoRoot, env, encoding: "utf8", timeout: 60_000 },
		);
		expect(result.status).toBe(1);
		expect(result.stderr).toContain(expected);
	}
}, 90_000);

describe("serve's auth mode", () => {
	it("shows --auth in help, with the config's default, code unless changed, and open as the other mode", () => {
		const help = spawnSync(
			process.execPath,
			["--import", "tsx", "src/index.ts", "serve", "--help"],
			{
				cwd: repoRoot,
				encoding: "utf8",
				timeout: 60_000,
			},
		);
		expect(help.stdout).toContain("--auth <mode>");
		expect(help.stdout.replace(/\s+/g, " ")).toContain(
			"(default: defaultAuthMode in the config, code unless changed)",
		);
		expect(help.stdout.replace(/\s+/g, " ")).toMatch(
			/open lets any browser or phone that reaches the server pair/,
		);
	}, 90_000);
});

it("exits 1 on --no-update-notifier and names the setting that replaces it", () => {
	const result = spawnSync(
		process.execPath,
		["--import", "tsx", "src/index.ts", "--no-update-notifier", "status"],
		{ cwd: repoRoot, env, encoding: "utf8", timeout: 60_000 },
	);
	expect(result.status).toBe(1);
	expect(result.stderr.trim()).toBe(
		"mdxserve: --no-update-notifier is now a setting. Run: mdxserve config set updateNotifier.enabled false",
	);
}, 90_000);
