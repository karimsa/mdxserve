import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { vi } from "vitest";
import { ConfigService } from "../../src/config/service.js";
import type { DiagramAgentSetting } from "../../src/config/schema.js";
import { DiagramsService } from "../../src/diagrams/service.js";
import type { DiagramAgentPort } from "../../src/diagrams/types.js";
export const draft = {
	mermaid: "erDiagram\n CUSTOMER ||--o{ ORDER : places",
	assumptions: [],
	changes: [],
};
/** A `DiagramsService` on a config in a temporary folder, with `codex` chosen unless `choose` is false. */
export function fixture(agents?: DiagramAgentPort, options: { choose?: boolean } = {}) {
	const folder = fs.mkdtempSync(path.join(os.tmpdir(), "diagram-test-"));
	const file = path.join(folder, "config.json");
	const config = new ConfigService(file);
	/** Write a choice to the config the way an edit or `config set` would, not through the service. */
	const choose = (agent: DiagramAgentSetting, models?: { codex: string; claude: string }) =>
		config.update((raw) => ({ ...raw, diagrams: { agent, ...(models && { models }) } }));
	if (options.choose !== false) choose("codex");
	const port = agents ?? {
		models: async () => [],
		probe: vi.fn(async () => [
			{ diagramAgent: "codex" as const, state: "ready" as const },
			{ diagramAgent: "claude" as const, state: "ready" as const },
		]),
		convert: vi.fn(async () => draft),
	};
	const validate = vi.fn(async () => null as string | null);
	return {
		file,
		config,
		choose,
		port,
		validate,
		service: new DiagramsService(config, port, validate, async (bytes) => bytes),
		cleanup: () => fs.rmSync(folder, { recursive: true, force: true }),
	};
}
export const input = {
	dialog: "5522ed28-b45f-4b29-8d87-05468fc9b750",
	revision: 1,
	text: "customer has orders",
};
