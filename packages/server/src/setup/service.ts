import path from "node:path";
import type { ConfigService } from "../config/service.js";
import { DIAGRAM_AGENT_SETTINGS, type DiagramAgentSetting } from "../config/schema.js";
import type { DiagramAgent, DiagramAgentPort } from "../diagrams/types.js";
import {
	discoverSkills,
	formatCommand,
	MCP_CLEANUPS,
	oxmgrHasEntry,
	oxmgrStartCommand,
	planSetup,
} from "./plan.js";
import type { CommandRunner } from "./runner.js";

type CleanupStatus = "removed" | "absent" | "not-installed";

export type SetupResult =
	| {
			kind: "ok";
			skills: "installed" | "none";
			cleanups: { client: string; status: CleanupStatus }[];
	  }
	| { kind: "error"; message: string };

/** Whether oxmgr can start the server, and the command it would run. */
export type OxmgrStatus =
	| { kind: "absent" }
	| { kind: "unknown"; message: string }
	| { kind: "available"; hasEntry: boolean; command: string };

/** What `setup` did about the diagram agent. */
export type DiagramSetupResult =
	/** The config already chooses one: nothing was asked or written. */
	| { kind: "configured"; agent: DiagramAgentSetting }
	/** The person chose one, and it was saved. */
	| { kind: "saved"; agent: DiagramAgentSetting }
	/** The person cancelled the question: nothing was written. */
	| { kind: "cancelled" }
	/** No one could be asked: nothing was written, and the server will detect this one. */
	| { kind: "detected"; agent: DiagramAgentSetting }
	| { kind: "error"; message: string };

/**
 * Asks which diagram agent to save, offered the signed-in ones and `disabled`; undefined when the
 * person cancels.
 */
type ChooseAgent = (
	ready: DiagramAgent[],
	defaultAgent: DiagramAgentSetting,
) => Promise<DiagramAgentSetting | undefined>;

const STDERR_TAIL_LINES = 5;

function stderrTail(stderr: string): string {
	return stderr.trim().split("\n").slice(-STDERR_TAIL_LINES).join("\n");
}

export class SetupService {
	private readonly pkgRoot: string;
	private readonly runner: CommandRunner;

	constructor(options: { pkgRoot: string; runner: CommandRunner }) {
		this.pkgRoot = options.pkgRoot;
		this.runner = options.runner;
	}

	/**
	 * Save the diagram agent a person chooses, when the config chooses none. With no one to ask
	 * (`choose` absent) it writes nothing and says what the server will detect at its start.
	 */
	async configureDiagrams(
		config: ConfigService,
		agents: DiagramAgentPort,
		choose?: ChooseAgent,
	): Promise<DiagramSetupResult> {
		const loaded = config.load();
		if (loaded.kind !== "ok") return loaded;
		const chosen = config.current().diagrams.agent;
		if (chosen !== undefined && chosen !== "auto") return { kind: "configured", agent: chosen };
		let ready: DiagramAgent[];
		try {
			const statuses = await agents.probe();
			ready = statuses
				.filter((status) => status.state === "ready")
				.map((status) => status.diagramAgent);
		} catch {
			return { kind: "error", message: "Could not check the local diagram agents" };
		}
		const detected = ready[0] ?? "disabled";
		// With no agent signed in there is nothing to choose between, and saving "disabled" would
		// stop the server from detecting one that is signed in later.
		if (!choose || ready.length === 0) return { kind: "detected", agent: detected };
		const choice = await choose(ready, detected);
		if (choice === undefined) return { kind: "cancelled" };
		// Someone may have chosen an agent elsewhere while the question was open: theirs stays.
		let newer: DiagramAgentSetting | undefined;
		const written = config.update((raw) => {
			const diagrams: Record<string, unknown> =
				typeof raw.diagrams === "object" && raw.diagrams !== null && !Array.isArray(raw.diagrams)
					? { ...raw.diagrams }
					: {};
			const saved = DIAGRAM_AGENT_SETTINGS.find((setting) => setting === diagrams.agent);
			if (saved !== undefined) {
				newer = saved;
				return raw;
			}
			return { ...raw, diagrams: { ...diagrams, agent: choice } };
		});
		if (written.kind !== "ok") return { kind: "error", message: written.message };
		if (newer !== undefined) return { kind: "configured", agent: newer };
		return { kind: "saved", agent: choice };
	}

	/** `interactive`: a terminal is attached, so `skills add` may ask the user its own questions. */
	async run(options: { interactive: boolean }): Promise<SetupResult> {
		const skillsRoot = path.join(this.pkgRoot, "skills");
		const hasSkills = discoverSkills(skillsRoot).length > 0;

		const available = new Set<string>();
		for (const cleanup of MCP_CLEANUPS) {
			if ((await this.runner.which(cleanup.client)) !== undefined) available.add(cleanup.client);
		}

		const statuses = new Map<string, CleanupStatus>();
		for (const step of planSetup({
			skillsRoot,
			hasSkills,
			available,
			interactive: options.interactive,
		})) {
			const result = await this.runner.run(step.command, step.args, { stdio: step.stdio });
			if (step.ignoreFailure) {
				statuses.set(step.command, result.code === 0 ? "removed" : "absent");
			} else if (result.code !== 0) {
				const tail = stderrTail(result.stderr);
				const base = `installing skills failed (npx skills add exited ${result.code})`;
				return { kind: "error", message: tail ? `${base}\n${tail}` : base };
			}
		}

		return {
			kind: "ok",
			skills: hasSkills ? "installed" : "none",
			cleanups: MCP_CLEANUPS.map((cleanup) => ({
				client: cleanup.client,
				status: statuses.get(cleanup.client) ?? "not-installed",
			})),
		};
	}

	/**
	 * Whether oxmgr is installed, and whether it already has an `mdxserve`
	 * process (then it is restarted rather than registered a second time).
	 */
	async detectOxmgr(): Promise<OxmgrStatus> {
		if ((await this.runner.which("oxmgr")) === undefined) return { kind: "absent" };
		const listed = await this.runner.run("oxmgr", ["list", "--json"], { stdio: "captured" });
		const hasEntry = listed.code === 0 ? oxmgrHasEntry(listed.stdout) : undefined;
		if (hasEntry === undefined) {
			return { kind: "unknown", message: "could not read `oxmgr list --json`" };
		}
		const { command, args } = oxmgrStartCommand(hasEntry);
		return { kind: "available", hasEntry, command: formatCommand(command, args) };
	}

	/** Starts (or restarts) the `mdxserve` process under oxmgr; does not wait for it to serve. */
	async startUnderOxmgr(
		hasEntry: boolean,
	): Promise<{ kind: "ok" } | { kind: "error"; message: string }> {
		const { command, args } = oxmgrStartCommand(hasEntry);
		const result = await this.runner.run(command, args, { stdio: "captured" });
		if (result.code === 0) return { kind: "ok" };
		const tail = stderrTail(result.stderr);
		const base = `${formatCommand(command, args)} exited ${result.code}`;
		return { kind: "error", message: tail ? `${base}\n${tail}` : base };
	}
}
