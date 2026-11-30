import { mountedRoots, type LiveServer } from "../servers/mounted-roots.js";
import { findFolderCandidates, type DirectoryResolver } from "../setup/folders.js";
import type { Prompter } from "./prompt.js";
import { runRootsAdd } from "./roots.js";

interface OfferFoldersDeps {
	server: LiveServer;
	cwd: string;
	home: string;
	/** A terminal is attached, so the user can be asked. */
	interactive: boolean;
	prompter: Prompter;
	resolveDirectory: DirectoryResolver;
	print: (line: string) => void;
	printError: (line: string) => void;
}

/** Quotes `dir` for a shell only when it needs it. */
function shellArg(dir: string): string {
	return /^[\w@%+=:,./-]+$/.test(dir) ? dir : `'${dir.replaceAll("'", `'\\''`)}'`;
}

/**
 * Setup's last step: offer the common folders found on this machine as roots
 * of the running server, each through the same path as `mdxserve roots add`.
 * Without a terminal, or without a server, it only prints what to run.
 * Resolves whether every accepted folder was added.
 */
export async function offerFolders(deps: OfferFoldersDeps): Promise<{ ok: boolean }> {
	deps.print("==> Offering folders to serve");
	const running = deps.server.serverRunning();
	let servedRoots: string[] = [];
	if (running) {
		const mounted = await mountedRoots(deps.server);
		if (mounted.kind === "error") {
			deps.printError(`mdxserve: ${mounted.message}`);
			return { ok: false };
		}
		if (mounted.kind === "ok") servedRoots = mounted.roots.map((root) => root.dir);
	}
	const candidates = findFolderCandidates({
		cwd: deps.cwd,
		home: deps.home,
		servedRoots,
		resolveDirectory: deps.resolveDirectory,
	});
	if (candidates.length === 0) {
		deps.print("no docs or agent plans folders to offer");
		return { ok: true };
	}

	if (!running || !deps.interactive) {
		deps.print(
			running
				? "Found these folders; serve them with:"
				: "Found these folders; start a server (`mdxserve serve`), then serve them with:",
		);
		for (const candidate of candidates) {
			deps.print(`  mdxserve roots add ${shellArg(candidate.dir)}   # ${candidate.reason}`);
		}
		return { ok: true };
	}

	const picked = await deps.prompter.checklist(
		"Folders to serve",
		candidates.map((candidate) => ({
			value: candidate.dir,
			label: `${candidate.dir} (${candidate.reason})`,
		})),
	);
	if (picked.kind === "cancelled") {
		deps.print("Cancelled; no folders added");
		return { ok: true };
	}
	if (picked.values.length === 0) {
		deps.print("no folders picked");
		return { ok: true };
	}
	let allAdded = true;
	// One `roots add` per folder, so a refused folder does not keep the others out.
	for (const dir of picked.values) {
		const outcome = await runRootsAdd([dir], {}, deps);
		for (const line of outcome.stdout) deps.print(line);
		for (const line of outcome.stderr) deps.printError(line);
		if (outcome.exitCode !== 0) allAdded = false;
	}
	return { ok: allAdded };
}
