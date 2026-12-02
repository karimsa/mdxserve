import path from "node:path";
import { ConfigService } from "../config/service.js";
import { readPackageVersion } from "../infra/pkg.js";
import { mdxserveHome } from "../servers/server-registry.js";

/** What a script that still passes the removed flag is told, on stderr, before it exits 1. */
export const REMOVED_UPDATE_NOTIFIER_FLAG =
	"mdxserve: --no-update-notifier is now a setting. Run: mdxserve config set updateNotifier.enabled false";

/**
 * @internal Exported for its tests.
 *
 * Whether this command may show an update notice: only to a person at a terminal, never in
 * machine output, and never when the config turns it off or does not load.
 */
export function updateCheckAllowed(options: {
	argv: readonly string[];
	env: NodeJS.ProcessEnv;
	terminal: boolean;
	config: ConfigService;
}): boolean {
	if (!options.terminal || "NO_UPDATE_NOTIFIER" in options.env) return false;
	if (
		options.argv.some((argument) =>
			["--json", "--version", "-V", "--help", "-h"].includes(argument),
		)
	)
		return false;
	// An invalid config skips the notice silently: it must never stop a command.
	if (options.config.load().kind !== "ok") return false;
	return options.config.current().updateNotifier.enabled;
}

/** Best-effort update notices for interactive CLI users, never machine output. */
export async function notifyAboutUpdates(): Promise<void> {
	if (
		!updateCheckAllowed({
			argv: process.argv,
			env: process.env,
			terminal: process.stdout.isTTY === true && process.stderr.isTTY === true,
			config: new ConfigService(path.join(mdxserveHome(), "config.json")),
		})
	)
		return;

	try {
		// Keep notifier dependencies off the path for noninteractive commands.
		// The library handles CI detection and runs registry checks in a detached
		// child process; this invocation only displays a previously cached update.
		const { default: updateNotifier } = await import("update-notifier");
		updateNotifier({
			pkg: { name: "@karimsa/mdxserve", version: readPackageVersion() },
			updateCheckInterval: 24 * 60 * 60 * 1000,
		}).notify({ defer: false });
	} catch {
		// An optional update notice must never prevent the command from running.
	}
}
