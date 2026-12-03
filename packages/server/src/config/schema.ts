import { AUTH_MODES } from "@mdxserve/shared/auth-mode";
import { z } from "zod";

export const DIAGRAM_AGENT_SETTINGS = ["codex", "claude", "disabled"] as const;
export type DiagramAgentSetting = (typeof DIAGRAM_AGENT_SETTINGS)[number];

/** A model name a diagram agent's CLI accepts as one argument: no spaces, no leading dash. */
export const diagramModelSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/);

/**
 * `config.json` in `MDXSERVE_HOME`: the server settings of this computer's mdxserve. Every object
 * is loose, so a key this version does not know survives a write. Defaults apply when the file is
 * parsed and are never written to it.
 */
export const configSchema = z.looseObject({
	roots: z.array(z.string().min(1)).default([]),
	/** Identity the server creates on its first start, not a setting: it has no default. */
	serverId: z.uuid().optional(),
	defaultAuthMode: z.enum(AUTH_MODES).default("code"),
	updateNotifier: z.looseObject({ enabled: z.boolean().default(true) }).prefault({}),
	diagrams: z
		.looseObject({
			/** Unset, or the old `"auto"`, means the server detects a signed-in agent. */
			agent: z.enum([...DIAGRAM_AGENT_SETTINGS, "auto"]).optional(),
			models: z
				.object({
					codex: diagramModelSchema.default("gpt-6-luna"),
					claude: diagramModelSchema.default("haiku"),
				})
				.prefault({}),
		})
		.prefault({}),
});
export type Config = z.infer<typeof configSchema>;
export const DEFAULT_CONFIG: Config = configSchema.parse({});
