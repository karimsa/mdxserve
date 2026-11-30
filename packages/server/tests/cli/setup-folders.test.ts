import { describe, expect, it } from "vitest";
import { offerFolders, type Prompter } from "../../src/cli/setup-folders.js";
import type { RootInfo } from "../../src/roots/root-info.js";
import { fakeLiveServer } from "../helpers/remote.js";

const EXISTING = new Set(["/work/docs", "/home/me/.claude/plans", "/home/me/.codex/plans"]);

/** A server whose roots start as `roots` and grow with every `addRoots`. */
function serverWith(roots: string[], options: { refuse?: string } = {}) {
	const served: RootInfo[] = roots.map((dir) => ({ name: dir, dir }));
	const addCalls: string[][] = [];
	const server = fakeLiveServer({
		remote: {
			listRoots: async () => ({ kind: "ok", value: { roots: [...served] } }),
			addRoots: async (dirs) => {
				addCalls.push(dirs);
				if (dirs.includes(options.refuse ?? "")) return { kind: "error", message: "refused" };
				served.push(...dirs.map((dir) => ({ name: dir, dir })));
				return { kind: "ok", value: { added: dirs, roots: [...served] } };
			},
		},
	});
	return { server, addCalls };
}

/** Answers each question from `answers` in turn, and records what was asked. */
function scriptedPrompter(answers: boolean[]): Prompter & { asked: string[] } {
	const asked: string[] = [];
	return {
		asked,
		async confirm(question) {
			asked.push(question);
			return answers[asked.length - 1] ?? true;
		},
	};
}

async function run(options: {
	server: ReturnType<typeof fakeLiveServer>;
	interactive: boolean;
	prompter: Prompter;
	existing?: ReadonlySet<string>;
	cwd?: string;
}) {
	const out: string[] = [];
	const err: string[] = [];
	const existing = options.existing ?? EXISTING;
	const result = await offerFolders({
		server: options.server,
		cwd: options.cwd ?? "/work",
		home: "/home/me",
		interactive: options.interactive,
		prompter: options.prompter,
		resolveDirectory: (dir) => (existing.has(dir) ? dir : undefined),
		print: (line) => out.push(line),
		printError: (line) => err.push(line),
	});
	return { result, out, err };
}

describe("offerFolders", () => {
	it("asks about each found folder by full path and reason, and adds the accepted ones", async () => {
		const { server, addCalls } = serverWith([]);
		const prompter = scriptedPrompter([true, false, true]);
		const { result, err } = await run({ server, interactive: true, prompter });
		expect(prompter.asked).toEqual([
			"Serve /work/docs (docs in the current folder)?",
			"Serve /home/me/.claude/plans (Claude Code plans)?",
			"Serve /home/me/.codex/plans (Codex plans)?",
		]);
		expect(addCalls).toEqual([["/work/docs"], ["/home/me/.codex/plans"]]);
		expect(result).toEqual({ ok: true });
		expect(err).toEqual([]);
	});

	it("prints what `mdxserve roots add` prints for each added folder", async () => {
		const { server } = serverWith([]);
		const { out } = await run({
			server,
			interactive: true,
			prompter: scriptedPrompter([true]),
			existing: new Set(["/work/docs"]),
		});
		expect(out).toEqual([
			"==> Offering folders to serve",
			"Added /work/docs",
			"Now serving:",
			"/work/docs",
		]);
	});

	it("does not offer a folder the server already serves, or one inside a served root", async () => {
		const { server, addCalls } = serverWith(["/work/docs", "/home/me/.claude"]);
		const prompter = scriptedPrompter([]);
		await run({ server, interactive: true, prompter });
		expect(prompter.asked).toEqual(["Serve /home/me/.codex/plans (Codex plans)?"]);
		expect(addCalls).toEqual([["/home/me/.codex/plans"]]);
	});

	it("reports a refused folder, keeps going, and fails the step", async () => {
		const { server, addCalls } = serverWith([], { refuse: "/work/docs" });
		const { result, err } = await run({
			server,
			interactive: true,
			prompter: scriptedPrompter([]),
		});
		expect(addCalls).toHaveLength(3);
		expect(err).toEqual(["mdxserve: refused"]);
		expect(result).toEqual({ ok: false });
	});

	it("without a terminal, asks nothing, adds nothing, and prints the commands", async () => {
		const { server, addCalls } = serverWith([]);
		const prompter = scriptedPrompter([]);
		const { out, result } = await run({ server, interactive: false, prompter });
		expect(prompter.asked).toEqual([]);
		expect(addCalls).toEqual([]);
		expect(result).toEqual({ ok: true });
		expect(out).toEqual([
			"==> Offering folders to serve",
			"Found these folders; serve them with:",
			"  mdxserve roots add /work/docs   # docs in the current folder",
			"  mdxserve roots add /home/me/.claude/plans   # Claude Code plans",
			"  mdxserve roots add /home/me/.codex/plans   # Codex plans",
		]);
	});

	it("without a server, asks nothing and says to start one first", async () => {
		const prompter = scriptedPrompter([]);
		const { out } = await run({
			server: fakeLiveServer({ running: false }),
			interactive: true,
			prompter,
			existing: new Set(["/home/me/.claude/plans"]),
		});
		expect(prompter.asked).toEqual([]);
		expect(out).toEqual([
			"==> Offering folders to serve",
			"Found these folders; start a server (`mdxserve serve`), then serve them with:",
			"  mdxserve roots add /home/me/.claude/plans   # Claude Code plans",
		]);
	});

	it("quotes a path with spaces in the printed command", async () => {
		const { out } = await run({
			server: fakeLiveServer({ running: false }),
			interactive: false,
			prompter: scriptedPrompter([]),
			cwd: "/work/it's here",
			existing: new Set(["/work/it's here/docs"]),
		});
		expect(out.at(-1)).toBe(
			"  mdxserve roots add '/work/it'\\''s here/docs'   # docs in the current folder",
		);
	});

	it("says so when there is nothing to offer", async () => {
		const { server } = serverWith([]);
		const { out } = await run({
			server,
			interactive: true,
			prompter: scriptedPrompter([]),
			existing: new Set(),
		});
		expect(out).toEqual([
			"==> Offering folders to serve",
			"no docs or agent plans folders to offer",
		]);
	});

	it("stops on an error listing the served roots", async () => {
		const server = fakeLiveServer({
			remote: { listRoots: async () => ({ kind: "error", message: "boom" }) },
		});
		const prompter = scriptedPrompter([]);
		const { result, err } = await run({ server, interactive: true, prompter });
		expect(result).toEqual({ ok: false });
		expect(err).toEqual(["mdxserve: boom"]);
		expect(prompter.asked).toEqual([]);
	});
});
