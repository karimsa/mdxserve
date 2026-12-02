import { z } from "zod";
export type DiagramAgent = "codex" | "claude";
export const draftSchema = z
	.object({
		mermaid: z.string().min(1).max(65536),
		assumptions: z.array(z.string().max(1000)).max(20),
		changes: z.array(z.string().max(1000)).max(20),
	})
	.strict();
export type DiagramDraft = z.infer<typeof draftSchema>;
export type DiagramAgentStatus = {
	diagramAgent: DiagramAgent;
	state: "ready" | "missing" | "signed-out" | "unsupported" | "error";
};
type DiagramInput = { text: string; image?: Buffer; model: string };
export type DiagramAgentModel = { id: string; label: string };
export interface DiagramAgentPort {
	models(diagramAgent: DiagramAgent, signal?: AbortSignal): Promise<DiagramAgentModel[]>;
	probe(signal?: AbortSignal): Promise<DiagramAgentStatus[]>;
	convert(
		diagramAgent: DiagramAgent,
		input: DiagramInput,
		signal: AbortSignal,
	): Promise<DiagramDraft>;
}
export type ValidationPort = (source: string, signal: AbortSignal) => Promise<string | null>;
export type ImagePort = (bytes: Buffer) => Promise<Buffer>;
