import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { SetupService } from "../../src/setup/service.js";
import { ConfigService } from "../../src/config/service.js";
import { DIAGRAM_AGENT_SETTINGS } from "../../src/config/schema.js";
import type { DiagramAgentStatus } from "../../src/diagrams/types.js";
import { fakeRunner } from "./fake-runner.js";
const folders: string[] = [];
afterEach(() => {
	for (const folder of folders.splice(0)) fs.rmSync(folder, { recursive: true, force: true });
});
function fixture() {
	const folder = fs.mkdtempSync(path.join(os.tmpdir(), "setup-diagram-"));
	folders.push(folder);
	const file = path.join(folder, "config.json");
	const config = new ConfigService(file);
	const service = new SetupService({
		pkgRoot: folder,
		runner: fakeRunner({ available: new Set(), exitCodes: () => 0 }),
	});
	const agents = {
		models: vi.fn(async () => []),
		probe: vi.fn(async (): Promise<DiagramAgentStatus[]> => [
			{ diagramAgent: "codex", state: "ready" },
			{ diagramAgent: "claude", state: "ready" },
		]),
		convert: vi.fn(),
	};
	const saved = () => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : undefined);
	return { file, config, service, agents, saved };
}

it("offers every signed-in agent and Disabled, starting on the first, and saves the choice", async () => {
	const { config, service, agents, saved } = fixture();
	const choose = vi.fn(async () => "claude" as const);
	expect(await service.configureDiagrams(config, agents, choose)).toEqual({
		kind: "saved",
		agent: "claude",
	});
	expect(choose).toHaveBeenCalledWith(["codex", "claude"], "codex");
	expect(saved()).toEqual({ diagrams: { agent: "claude" } });
	expect(agents.models).not.toHaveBeenCalled();
	expect(agents.convert).not.toHaveBeenCalled();
});

it("does not ask, and saves nothing, when no agent is signed in", async () => {
	const { config, service, agents, saved } = fixture();
	agents.probe.mockResolvedValue([{ diagramAgent: "codex", state: "signed-out" }]);
	const choose = vi.fn(async () => "disabled" as const);
	expect(await service.configureDiagrams(config, agents, choose)).toEqual({
		kind: "detected",
		agent: "disabled",
	});
	expect(choose).not.toHaveBeenCalled();
	expect(saved()).toBeUndefined();
});

it("writes nothing when the person cancels", async () => {
	const { config, service, agents, saved } = fixture();
	expect(await service.configureDiagrams(config, agents, async () => undefined)).toEqual({
		kind: "cancelled",
	});
	expect(saved()).toBeUndefined();
});

it("without a terminal writes nothing and says what the server will detect", async () => {
	const { config, service, agents, saved } = fixture();
	agents.probe.mockResolvedValue([
		{ diagramAgent: "codex", state: "missing" },
		{ diagramAgent: "claude", state: "ready" },
	]);
	expect(await service.configureDiagrams(config, agents)).toEqual({
		kind: "detected",
		agent: "claude",
	});
	expect(saved()).toBeUndefined();
});

it.each(DIAGRAM_AGENT_SETTINGS)(
	"keeps a chosen %s and its models without probing, asking or writing",
	async (agent) => {
		const { file, config, service, agents } = fixture();
		const content = JSON.stringify({
			diagrams: { agent, models: { codex: "custom-codex", claude: "custom-claude" } },
		});
		fs.writeFileSync(file, content);
		const choose = vi.fn();
		expect(await service.configureDiagrams(config, agents, choose)).toEqual({
			kind: "configured",
			agent,
		});
		expect(agents.probe).not.toHaveBeenCalled();
		expect(choose).not.toHaveBeenCalled();
		expect(fs.readFileSync(file, "utf8")).toBe(content);
	},
);

it("keeps an agent saved elsewhere while the question was open", async () => {
	const { file, config, service, agents, saved } = fixture();
	const choose = async () => {
		fs.writeFileSync(file, JSON.stringify({ diagrams: { agent: "claude" } }));
		return "codex" as const;
	};
	expect(await service.configureDiagrams(config, agents, choose)).toEqual({
		kind: "configured",
		agent: "claude",
	});
	expect(saved()).toEqual({ diagrams: { agent: "claude" } });
});

it("asks again for the old auto, and keeps the models and unknown keys when saving", async () => {
	const { file, config, service, agents, saved } = fixture();
	fs.writeFileSync(
		file,
		JSON.stringify({ roots: ["/docs"], diagrams: { agent: "auto", models: { codex: "x1" } } }),
	);
	expect(await service.configureDiagrams(config, agents, async () => "codex")).toEqual({
		kind: "saved",
		agent: "codex",
	});
	expect(saved()).toEqual({
		roots: ["/docs"],
		diagrams: { agent: "codex", models: { codex: "x1" } },
	});
});

it("reports a probe failure and a config that is not valid, writing nothing", async () => {
	const { file, config, service, agents, saved } = fixture();
	agents.probe.mockRejectedValueOnce(new Error("unavailable"));
	expect(await service.configureDiagrams(config, agents, async () => "codex")).toMatchObject({
		kind: "error",
	});
	expect(saved()).toBeUndefined();
	fs.writeFileSync(file, '{"defaultAuthMode":"maybe"}');
	expect(await service.configureDiagrams(config, agents, async () => "codex")).toMatchObject({
		kind: "error",
		message: expect.stringContaining("defaultAuthMode"),
	});
});
