import type { LiveServer } from "../servers/mounted-roots.js";
import type { SetupService } from "../setup/service.js";
import type { Prompter } from "./prompt.js";

/** How long setup waits for a server it started under oxmgr to answer. */
const START_WAIT_MS = 10_000;
const POLL_INTERVAL_MS = 250;

interface OfferServerDeps {
	service: Pick<SetupService, "detectOxmgr" | "startUnderOxmgr">;
	server: LiveServer;
	/** A terminal is attached, so the user can be asked. */
	interactive: boolean;
	prompter: Prompter;
	sleep: (ms: number) => Promise<void>;
	print: (line: string) => void;
	printError: (line: string) => void;
}

/** Whether the server is recorded as running and answers a request. */
async function serverAnswers(server: LiveServer): Promise<boolean> {
	return server.serverRunning() && (await server.remote.listRoots()).kind === "ok";
}

/**
 * Before folders are offered: when no server runs and oxmgr is installed,
 * offer to start mdxserve under oxmgr (the `mdxserve:run` skill's command),
 * then wait briefly for it to answer. Without a terminal, only print the
 * command. Without oxmgr, or with a server running, do nothing.
 */
export async function offerServer(deps: OfferServerDeps): Promise<void> {
	if (deps.server.serverRunning()) return;
	const oxmgr = await deps.service.detectOxmgr();
	if (oxmgr.kind === "absent") return;
	deps.print("==> Starting the server");
	if (oxmgr.kind === "unknown") {
		deps.print(`${oxmgr.message}; not starting mdxserve under oxmgr`);
		return;
	}
	if (!deps.interactive) {
		deps.print(`No server is running; start one under oxmgr with: ${oxmgr.command}`);
		return;
	}
	const accepted = await deps.prompter.confirm(
		`No server is running. Start mdxserve under oxmgr (${oxmgr.command})?`,
	);
	if (!accepted) return;
	const started = await deps.service.startUnderOxmgr(oxmgr.hasEntry);
	if (started.kind === "error") {
		deps.printError(`mdxserve: ${started.message}`);
		return;
	}
	for (let waited = 0; waited < START_WAIT_MS; waited += POLL_INTERVAL_MS) {
		if (await serverAnswers(deps.server)) {
			deps.print("mdxserve is running under oxmgr (`oxmgr logs mdxserve` shows its URL)");
			return;
		}
		await deps.sleep(POLL_INTERVAL_MS);
	}
	deps.print(
		`mdxserve did not answer within ${START_WAIT_MS / 1000} seconds; check \`oxmgr logs mdxserve\``,
	);
}
