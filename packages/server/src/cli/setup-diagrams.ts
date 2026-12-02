import path from "node:path";
import type { SetupService } from "../setup/service.js";
import type { DiagramAgentSetting } from "../config/schema.js";
import { ConfigService } from "../config/service.js";
import { mdxserveHome } from "../servers/server-registry.js";
import { localDiagramAgentPort } from "../diagrams/adapters/agents.js";
import type { Prompter } from "./prompt.js";

const AGENT_LABELS: Record<DiagramAgentSetting, string> = {
	codex: "Codex",
	claude: "Claude Code",
	disabled: "Disabled",
};

/** Terminal presentation only; setup owns detection and what is saved. */
export async function setupDiagrams(
	service: SetupService,
	options: { interactive: boolean; prompter: Prompter; print: (line: string) => void },
): Promise<void> {
	const config = new ConfigService(path.join(mdxserveHome(), "config.json"));
	const choose = options.interactive
		? async (ready: DiagramAgentSetting[], defaultAgent: DiagramAgentSetting) => {
				const offered: DiagramAgentSetting[] = [...ready, "disabled"];
				const answer = await options.prompter.select(
					"Diagram agent",
					offered.map((agent) => ({ value: agent, label: AGENT_LABELS[agent] })),
					defaultAgent,
				);
				return answer.kind === "chosen"
					? offered.find((agent) => agent === answer.value)
					: undefined;
			}
		: undefined;
	const result = await service.configureDiagrams(config, localDiagramAgentPort(), choose);
	switch (result.kind) {
		case "error":
			throw new Error(result.message);
		case "configured":
			options.print(
				`Diagram agent: ${result.agent}, chosen in the config. Change it in Settings → Diagrams or with \`mdxserve config set diagrams.agent <agent>\`.`,
			);
			return;
		case "saved":
			options.print(
				`Diagram agent: ${result.agent}, saved. Change the model in Settings → Diagrams.`,
			);
			return;
		case "cancelled":
			options.print("Diagram agent: not saved; the server detects a signed-in one at each start.");
			return;
		case "detected":
			options.print(
				result.agent === "disabled"
					? "Diagram agent: none signed in; diagram conversion stays off until one is."
					: `Diagram agent: the server will use ${result.agent}, the signed-in one it detects at start.`,
			);
	}
}
