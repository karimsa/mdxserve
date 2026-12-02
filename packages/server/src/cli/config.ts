import { AUTH_MODES } from "@mdxserve/shared/auth-mode";
import { z } from "zod";
import type { ConfigService } from "../config/service.js";
import {
	DEFAULT_CONFIG,
	DIAGRAM_AGENT_SETTINGS,
	diagramModelSchema,
	type Config,
} from "../config/schema.js";
import type { DiagramAgentPort } from "../diagrams/types.js";
import { fail, ok, type CommandOutcome } from "./outcome.js";

interface ConfigDeps {
	/** Not loaded yet: each command loads it, and an invalid file stops the command. */
	config: ConfigService;
	/** Asked which diagram agent is signed in, only when the config chooses none. */
	agents: DiagramAgentPort;
}

type Source = "set" | "default" | "detected";
type Row = { key: string; value: unknown; source: Source };

/** The settings `config set` and `config unset` change, and how each reads its text value. */
const SETTABLE = {
	defaultAuthMode: z.enum(AUTH_MODES),
	"updateNotifier.enabled": z
		.enum(["true", "false"], { error: "expected true or false" })
		.transform((value) => value === "true"),
	"diagrams.agent": z.enum(DIAGRAM_AGENT_SETTINGS),
	"diagrams.models.codex": diagramModelSchema,
	"diagrams.models.claude": diagramModelSchema,
} as const;
type SettableKey = keyof typeof SETTABLE;

/** Keys `config get` and `config list` show but never change. */
const READ_ONLY = ["roots", "serverId"] as const;

function isSettable(key: string): key is SettableKey {
	return Object.hasOwn(SETTABLE, key);
}

/** Why a key cannot be set or unset; undefined when it can. */
function refusal(key: string): string | undefined {
	if (key === "roots") return "use `mdxserve roots add` or `mdxserve roots remove`";
	if (key === "serverId") return "the server id cannot be set";
	if (!isSettable(key)) return `unknown setting: ${key}`;
	return undefined;
}

function valueAt(config: Config, key: string): unknown {
	let node: unknown = config;
	for (const part of key.split(".")) node = (node as Record<string, unknown>)[part];
	return node;
}

/** The agent the server would detect now: the first signed-in one, or disabled. */
async function detectedAgent(agents: DiagramAgentPort): Promise<string> {
	try {
		const statuses = await agents.probe();
		return statuses.find((status) => status.state === "ready")?.diagramAgent ?? "disabled";
	} catch {
		return "disabled";
	}
}

async function row(key: string, deps: ConfigDeps): Promise<Row> {
	const current = deps.config.current();
	if (key === "diagrams.agent") {
		const agent = current.diagrams.agent;
		// Unset, or the old "auto", means the server detects one.
		if (agent === undefined || agent === "auto")
			return { key, value: await detectedAgent(deps.agents), source: "detected" };
		return { key, value: agent, source: "set" };
	}
	return {
		key,
		value: valueAt(current, key) ?? null,
		source: deps.config.isSet(key) ? "set" : "default",
	};
}

function formatValue(value: unknown): string {
	if (value === null) return "(none)";
	return typeof value === "string" ? value : JSON.stringify(value);
}

function loadError(deps: ConfigDeps): CommandOutcome | undefined {
	const loaded = deps.config.load();
	return loaded.kind === "ok" ? undefined : fail(loaded.message);
}

export async function runConfigList(
	options: { json?: boolean },
	deps: ConfigDeps,
): Promise<CommandOutcome> {
	const failed = loadError(deps);
	if (failed) return failed;
	const rows: Row[] = [];
	for (const key of [...READ_ONLY, ...Object.keys(SETTABLE)]) rows.push(await row(key, deps));
	if (options.json)
		return ok([
			JSON.stringify(
				Object.fromEntries(rows.map(({ key, value, source }) => [key, { value, source }])),
				null,
				2,
			),
		]);
	const width = Math.max(...rows.map(({ key }) => key.length)) + 2;
	return ok(
		rows.map(({ key, value, source }) => `${key.padEnd(width)}${formatValue(value)} (${source})`),
	);
}

export async function runConfigGet(key: string, deps: ConfigDeps): Promise<CommandOutcome> {
	const failed = loadError(deps);
	if (failed) return failed;
	if (!isSettable(key) && !READ_ONLY.some((readOnly) => readOnly === key))
		return fail(`unknown setting: ${key}`);
	return ok([formatValue((await row(key, deps)).value)]);
}

export function runConfigSet(key: string, text: string, deps: ConfigDeps): CommandOutcome {
	const failed = loadError(deps);
	if (failed) return failed;
	const refused = refusal(key);
	if (refused || !isSettable(key)) return fail(refused ?? `unknown setting: ${key}`);
	const parsed = SETTABLE[key].safeParse(text);
	if (!parsed.success)
		return fail(`${key}: ${parsed.error.issues.map((issue) => issue.message).join("; ")}`);
	const value = parsed.data;
	// A value that is only the default is not added to the file: it already applies.
	if (!deps.config.isSet(key) && valueAt(DEFAULT_CONFIG, key) === value)
		return ok([`${key} is ${formatValue(value)}`]);
	const parts = key.split(".");
	const result = deps.config.update((raw) => {
		let node: Record<string, unknown> = raw;
		for (const part of parts.slice(0, -1)) {
			const child = node[part];
			if (typeof child !== "object" || child === null || Array.isArray(child)) node[part] = {};
			node = node[part] as Record<string, unknown>;
		}
		node[parts.at(-1)!] = value;
		return raw;
	});
	if (result.kind !== "ok") return fail(result.message);
	return ok([`${key} is ${formatValue(value)}`]);
}

export function runConfigUnset(key: string, deps: ConfigDeps): CommandOutcome {
	const failed = loadError(deps);
	if (failed) return failed;
	const refused = refusal(key);
	if (refused) return fail(refused);
	if (!deps.config.isSet(key)) return ok([`${key} is not set`]);
	const parts = key.split(".");
	const result = deps.config.update((raw) => {
		// Walk down to the key, remembering each object, then drop the key and any object it
		// leaves empty.
		const path: Record<string, unknown>[] = [raw];
		for (const part of parts.slice(0, -1)) path.push(path.at(-1)![part] as Record<string, unknown>);
		for (let depth = parts.length - 1; depth >= 0; depth--) {
			const parent = path[depth]!;
			const child = parent[parts[depth]!];
			const isLeaf = depth === parts.length - 1;
			if (
				isLeaf ||
				(typeof child === "object" && child !== null && Object.keys(child).length === 0)
			)
				delete parent[parts[depth]!];
			else break;
		}
		return raw;
	});
	if (result.kind !== "ok") return fail(result.message);
	return ok([`${key} is unset`]);
}
