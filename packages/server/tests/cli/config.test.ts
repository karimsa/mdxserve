import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConfigService } from "../../src/config/service.js";
import { runConfigGet, runConfigList, runConfigSet, runConfigUnset } from "../../src/cli/config.js";
import type { DiagramAgentStatus } from "../../src/diagrams/types.js";

let folder: string;
let file: string;
let probe: ReturnType<typeof vi.fn<() => Promise<DiagramAgentStatus[]>>>;

beforeEach(() => {
	folder = fs.mkdtempSync(path.join(os.tmpdir(), "mdxserve-cli-config-"));
	file = path.join(folder, "config.json");
	probe = vi.fn(async (): Promise<DiagramAgentStatus[]> => [
		{ diagramAgent: "codex", state: "signed-out" },
		{ diagramAgent: "claude", state: "ready" },
	]);
});
afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

/** A fresh process each time, as each `mdxserve config` command is. */
const deps = () => ({
	config: new ConfigService(file),
	agents: { models: vi.fn(), probe, convert: vi.fn() },
});
const stored = () => JSON.parse(fs.readFileSync(file, "utf8"));

describe("config list", () => {
	it("prints every setting with its source, detects the diagram agent, and creates no file", async () => {
		const outcome = await runConfigList({}, deps());
		expect(outcome.exitCode).toBe(0);
		expect(outcome.stdout.map((line) => line.replace(/\s+/g, " "))).toEqual([
			"roots [] (default)",
			"serverId (none) (default)",
			"defaultAuthMode code (default)",
			"updateNotifier.enabled true (default)",
			"diagrams.agent claude (detected)",
			"diagrams.models.codex gpt-6-luna (default)",
			"diagrams.models.claude haiku (default)",
		]);
		expect(fs.existsSync(file)).toBe(false);
	});

	it("says (set) for what the file holds, and does not probe when an agent is chosen", async () => {
		fs.writeFileSync(
			file,
			JSON.stringify({ roots: ["/docs"], defaultAuthMode: "open", diagrams: { agent: "codex" } }),
		);
		const outcome = await runConfigList({ json: true }, deps());
		expect(JSON.parse(outcome.stdout.join("\n"))).toMatchObject({
			roots: { value: ["/docs"], source: "set" },
			serverId: { value: null, source: "default" },
			defaultAuthMode: { value: "open", source: "set" },
			"updateNotifier.enabled": { value: true, source: "default" },
			"diagrams.agent": { value: "codex", source: "set" },
		});
		expect(probe).not.toHaveBeenCalled();
	});

	it("says disabled (detected) when no agent is signed in or the probe fails", async () => {
		probe.mockResolvedValueOnce([]);
		expect((await runConfigList({}, deps())).stdout.join("\n")).toMatch(
			/diagrams\.agent\s+disabled \(detected\)/,
		);
		probe.mockRejectedValueOnce(new Error("no CLI"));
		expect((await runConfigList({}, deps())).stdout.join("\n")).toMatch(
			/diagrams\.agent\s+disabled \(detected\)/,
		);
	});
});

describe("config get", () => {
	it("prints one effective value", async () => {
		expect((await runConfigGet("defaultAuthMode", deps())).stdout).toEqual(["code"]);
		expect((await runConfigGet("diagrams.agent", deps())).stdout).toEqual(["claude"]);
		fs.writeFileSync(file, JSON.stringify({ roots: ["/docs"] }));
		expect((await runConfigGet("roots", deps())).stdout).toEqual(['["/docs"]']);
	});

	it("refuses an unknown key", async () => {
		expect(await runConfigGet("theme", deps())).toEqual({
			exitCode: 1,
			stdout: [],
			stderr: ["mdxserve: unknown setting: theme"],
		});
	});
});

describe("config set", () => {
	it("validates and writes each settable key, keeping the rest of the file", () => {
		fs.writeFileSync(file, JSON.stringify({ roots: ["/docs"], other: 1 }));
		for (const [key, value] of [
			["defaultAuthMode", "open"],
			["updateNotifier.enabled", "false"],
			["diagrams.agent", "codex"],
			["diagrams.models.codex", "o9-mini"],
			["diagrams.models.claude", "sonnet"],
		] as const)
			expect(runConfigSet(key, value, deps()).exitCode).toBe(0);
		expect(stored()).toEqual({
			roots: ["/docs"],
			other: 1,
			defaultAuthMode: "open",
			updateNotifier: { enabled: false },
			diagrams: { agent: "codex", models: { codex: "o9-mini", claude: "sonnet" } },
		});
	});

	it("does not add a key whose value is only its default", () => {
		expect(runConfigSet("updateNotifier.enabled", "true", deps())).toMatchObject({
			exitCode: 0,
			stdout: ["updateNotifier.enabled is true"],
		});
		expect(fs.existsSync(file)).toBe(false);
	});

	it.each([
		["defaultAuthMode", "none"],
		["updateNotifier.enabled", "no"],
		["diagrams.agent", "auto"],
		["diagrams.models.codex", "--bad"],
	])("reports the schema's message for %s %s and writes nothing", (key, value) => {
		const outcome = runConfigSet(key, value, deps());
		expect(outcome.exitCode).toBe(1);
		expect(outcome.stderr[0]).toContain(key);
		expect(fs.existsSync(file)).toBe(false);
	});

	it.each([
		["roots", "use `mdxserve roots add` or `mdxserve roots remove`"],
		["serverId", "the server id cannot be set"],
		["theme", "unknown setting: theme"],
		["diagrams", "unknown setting: diagrams"],
	])("refuses %s", (key, message) => {
		expect(runConfigSet(key, "x", deps())).toEqual({
			exitCode: 1,
			stdout: [],
			stderr: [`mdxserve: ${message}`],
		});
		expect(runConfigUnset(key, deps())).toEqual({
			exitCode: 1,
			stdout: [],
			stderr: [`mdxserve: ${message}`],
		});
	});
});

describe("config unset", () => {
	it("removes a setting, and the object it leaves empty, so the default or detection applies", async () => {
		fs.writeFileSync(
			file,
			JSON.stringify({
				updateNotifier: { enabled: false },
				diagrams: { agent: "disabled", models: { codex: "o9" } },
			}),
		);
		expect(runConfigUnset("updateNotifier.enabled", deps()).exitCode).toBe(0);
		expect(runConfigUnset("diagrams.agent", deps()).exitCode).toBe(0);
		expect(stored()).toEqual({ diagrams: { models: { codex: "o9" } } });
		expect((await runConfigGet("diagrams.agent", deps())).stdout).toEqual(["claude"]);
		expect(runConfigUnset("defaultAuthMode", deps()).stdout).toEqual([
			"defaultAuthMode is not set",
		]);
	});
});

it("stops every command on a config that is not valid, touching nothing", async () => {
	const content = '{"defaultAuthMode":"none"}';
	fs.writeFileSync(file, content);
	for (const outcome of [
		await runConfigList({}, deps()),
		await runConfigGet("defaultAuthMode", deps()),
		runConfigSet("defaultAuthMode", "open", deps()),
		runConfigUnset("defaultAuthMode", deps()),
	]) {
		expect(outcome.exitCode).toBe(1);
		expect(outcome.stderr[0]).toContain("defaultAuthMode");
	}
	expect(fs.readFileSync(file, "utf8")).toBe(content);
});
