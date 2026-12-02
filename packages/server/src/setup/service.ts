import path from "node:path";
import type { PreferencesService, PreferenceResult } from "../preferences/service.js";
import type { DiagramAgentPort } from "../diagrams/types.js";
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

const STDERR_TAIL_LINES = 5;

function stderrTail(stderr: string): string {
	return stderr.trim().split("\n").slice(-STDERR_TAIL_LINES).join("\n");
}

export class SetupService {
	private readonly pkgRoot: string;
	private readonly runner: CommandRunner;
	private readonly diagramSetups = new WeakMap<PreferencesService, Promise<PreferenceResult>>();

	constructor(options: { pkgRoot: string; runner: CommandRunner }) {
		this.pkgRoot = options.pkgRoot;
		this.runner = options.runner;
	}

	async configureDiagrams(
		preferences: PreferencesService,
		agents: DiagramAgentPort,
	): Promise<PreferenceResult> {
		const pending = this.diagramSetups.get(preferences);
		if (pending) return pending;
		const work = this.initializeDiagrams(preferences, agents);
		this.diagramSetups.set(preferences, work);
		try {
			return await work;
		} finally {
			this.diagramSetups.delete(preferences);
		}
	}

	private async initializeDiagrams(
		preferences: PreferencesService,
		agents: DiagramAgentPort,
	): Promise<PreferenceResult> {
		const existing = preferences.read();
		if (existing.kind !== "ok" || existing.configured) return existing;
		try {
			const statuses = await agents.probe();
			// A Settings save during detection takes precedence over setup's suggestion.
			const latest = preferences.read();
			if (latest.kind !== "ok" || latest.configured) return latest;
			const detected =
				statuses.find((status) => status.state === "ready")?.diagramAgent ?? "disabled";
			return preferences.set(detected, latest.models);
		} catch {
			return { kind: "error", message: "Could not check the local diagram agents" };
		}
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
