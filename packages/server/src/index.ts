import { setupDiagrams } from "./cli/setup-diagrams.js";
import { offerFolders } from "./cli/setup-folders.js";
import { offerServer } from "./cli/setup-server.js";
import { terminalPrompter } from "./cli/prompt.js";
import { resolveDirectory } from "./setup/folders.js";
import os from "node:os";
import path from "node:path";
import { Command } from "commander";
import { startServer } from "./http/start.js";
import { loadRegistry, formatComponent, formatComponentTable } from "./components/registry.js";
import { ComponentsService } from "./components/service.js";
import { readPackageVersion } from "./infra/pkg.js";
import { cleanCache, getCacheHome } from "./infra/cache.js";
import { serverBaseUrl } from "./servers/remote.js";
import { RootsService } from "./roots/service.js";
import { ServerRegistry } from "./servers/server-registry.js";
import { liveServerFrom } from "./servers/mounted-roots.js";
import { NO_SERVER_MESSAGE } from "./cli/format.js";
import { printOutcome } from "./cli/outcome.js";
import { runValidate } from "./cli/validate.js";
import { runSearch } from "./cli/search.js";
import { runDocs } from "./cli/docs.js";
import { runRootsAdd, runRootsList, runRootsRemove } from "./cli/roots.js";
import { getPackageRoot } from "./infra/pkg.js";
import { SetupService } from "./setup/service.js";
import { zxCommandRunner } from "./setup/runner.js";
import { notifyAboutUpdates, REMOVED_UPDATE_NOTIFIER_FLAG } from "./cli/updates.js";
import { runConfigGet, runConfigList, runConfigSet, runConfigUnset } from "./cli/config.js";
import { ConfigService } from "./config/service.js";
import { serveAuthMode } from "./cli/serve-auth.js";
import { localDiagramAgentPort } from "./diagrams/adapters/agents.js";
import { runPair } from "./cli/pair.js";
import { runDevices, runDevicesPick, runUnpair } from "./cli/devices.js";
import { runRotateKey } from "./cli/rotate-key.js";
import { defaultBrowserOpener, defaultDocumentOpener } from "./cli/open-browser.js";
import { runOpen } from "./cli/open.js";
import { runPicker } from "./infra/process-runner.js";
import { mdxserveHome } from "./servers/server-registry.js";
import { ServerLock } from "./servers/server-lock.js";
import { readServerId } from "./server-info/server-id.js";
import { keyFileName, rotateOffline } from "./auth/open.js";
import { keychainStore } from "./auth/adapters/keychain.js";
import { keyFileStore } from "./auth/adapters/key-file.js";
import { pairedDeviceFileStore } from "./auth/paired-device-file.js";

/** The commands `mdxserve --help` ends with: each a command to copy and one sentence on what it does. */
const HELP_EXAMPLES: Array<{ command: string; does: string }> = [
	{ command: "mdxserve serve -w ~/notes", does: "Serve a folder at http://127.0.0.1:4040." },
	{
		command: "mdxserve roots add ~/work/docs",
		does: "Add a folder as a root of the running server.",
	},
	{ command: "mdxserve pair --open", does: "Pair this computer's browser with the server." },
	{ command: "mdxserve pair", does: "Show a QR code to pair a phone or another computer." },
	{ command: "mdxserve validate docs/plan.md", does: "Check a document for errors." },
	{ command: 'mdxserve search "rate limit"', does: "Search the documents under the roots." },
	{ command: "mdxserve open docs/plan.md", does: "Show a document on a paired device." },
	{ command: "mdxserve setup", does: "Install the agent skills and start the server." },
];

function helpExamples(): string {
	const width = Math.max(...HELP_EXAMPLES.map((example) => example.command.length));
	const lines = HELP_EXAMPLES.map(
		(example) => `  ${example.command.padEnd(width)}  ${example.does}`,
	);
	return ["", "Examples:", ...lines].join("\n");
}

const program = new Command();

const NOT_RUNNING = `mdxserve: ${NO_SERVER_MESSAGE}`;

/** The headings `mdxserve --help` lists the commands under, in the order they first appear. */
const HELP_GROUPS = {
	server: "Server:",
	documents: "Documents:",
	devices: "Paired devices:",
	setup: "Setup and maintenance:",
};

/** The config in `MDXSERVE_HOME`, not loaded yet. */
function homeConfig(): ConfigService {
	return new ConfigService(path.join(mdxserveHome(), "config.json"));
}

program
	.name("mdxserve")
	.description("Serve a folder of Markdown/MDX files as documents")
	.version(readPackageVersion());

program
	.command("serve", { isDefault: true })
	.helpGroup(HELP_GROUPS.server)
	.description(
		"Start the server; add roots with -w (repeatable) or later with `mdxserve roots add <dir>`",
	)
	.option("-p, --port <n>", "port to listen on", "4040")
	.option(
		"--host <host>",
		"host to bind to (non-loopback defaults to restricted permissions)",
		"127.0.0.1",
	)
	.option("--dangerous-allow-network", "allow --permissions full on a non-loopback interface")
	.option("--permissions <mode>", "permission mode: full or restricted (default depends on host)")
	.option(
		"-w, --watch <dir>",
		"add this folder as a root (repeatable)",
		(value: string, acc: string[]) => acc.concat(value),
		[] as string[],
	)
	.option("--name <name>", "what apps call this server (default: this computer's hostname)")
	.option(
		"--no-tailscale",
		"do not look for `tailscale serve` (otherwise its addresses get live updates and are printed)",
	)
	.option("--no-advertise", "do not advertise this server on the local network with Bonjour")
	.option(
		"--allow-host <host>",
		"also answer requests for this host name, e.g. behind a reverse proxy (repeatable)",
		(value: string, acc: string[]) => acc.concat(value),
		[] as string[],
	)
	.option(
		"--auth <mode>",
		"who may pair: code needs a pairing code from `mdxserve devices pair`; open lets any browser or phone that reaches the server pair (default: defaultAuthMode in the config, code unless changed)",
	)
	.action(
		async (opts: {
			port: string;
			host: string;
			watch: string[];
			dangerousAllowNetwork?: boolean;
			permissions?: string;
			tailscale: boolean;
			advertise: boolean;
			name?: string;
			allowHost: string[];
			auth?: string;
		}) => {
			const inputs = opts.watch;

			// Which directories may be served together — existence, dedupe by
			// realpath, no "/", no nesting — is RootsService's call, not the CLI's.
			const admitted = await new RootsService(process.cwd()).admit(inputs);
			if (admitted.kind !== "ok") {
				console.error(`mdxserve: ${admitted.message}`);
				process.exitCode = 1;
				return;
			}
			const { roots } = admitted;

			const port = Number.parseInt(opts.port, 10);
			if (Number.isNaN(port)) {
				console.error(`mdxserve: invalid port: ${opts.port}`);
				process.exitCode = 1;
				return;
			}

			const auth = serveAuthMode(opts.auth, homeConfig());
			if (auth.kind !== "ok") {
				console.error(`mdxserve: ${auth.message}`);
				process.exitCode = 1;
				return;
			}

			const outcome = await startServer({
				roots,
				port,
				host: opts.host,
				dangerousAllowNetwork: opts.dangerousAllowNetwork,
				permissions: opts.permissions,
				tailscale: opts.tailscale,
				advertise: opts.advertise,
				name: opts.name,
				allowHosts: opts.allowHost,
				auth: auth.auth,
			});
			if (outcome.kind === "ok") return;
			process.exitCode = 1;
			if (outcome.kind === "error") {
				console.error(`mdxserve: ${outcome.message}`);
				return;
			}
			if (outcome.port === undefined) {
				console.error(
					`mdxserve: a server is already starting (pid ${outcome.pid}); these startup options were not applied. Run \`mdxserve status\` in a moment`,
				);
				return;
			}
			const url = serverBaseUrl({ host: outcome.host ?? "127.0.0.1", port: outcome.port });
			console.error(
				[
					`mdxserve: a server is already running (pid ${outcome.pid}) at ${url}`,
					"  these startup options were not applied; the existing server keeps its permissions",
					"  add a folder to it:      mdxserve roots add <dir>",
					"  see what it is serving:  mdxserve status",
					"  stop it (Ctrl-C, or your process manager) before starting another",
				].join("\n"),
			);
		},
	);

const roots = program
	.command("roots")
	.helpGroup(HELP_GROUPS.server)
	.description("Manage the roots of the running server");

roots
	.command("add <dirs...>")
	.description("Add one or more folders as roots of the running server")
	.option("--json", "print the result as JSON")
	.action(async (dirs: string[], opts: { json?: boolean }) => {
		printOutcome(
			await runRootsAdd(dirs, opts, {
				server: liveServerFrom(new ServerRegistry()),
				cwd: process.cwd(),
				home: os.homedir(),
			}),
		);
	});

roots
	.command("remove <dirs...>")
	.description("Remove one or more roots from the running server")
	.option("--json", "print the result as JSON")
	.action(async (dirs: string[], opts: { json?: boolean }) => {
		printOutcome(
			await runRootsRemove(dirs, opts, {
				server: liveServerFrom(new ServerRegistry()),
				cwd: process.cwd(),
				home: os.homedir(),
			}),
		);
	});

roots
	.command("list")
	.description("List the roots of the running server")
	.option("--json", "print the result as JSON")
	.action(async (opts: { json?: boolean }) => {
		printOutcome(await runRootsList(opts, { server: liveServerFrom(new ServerRegistry()) }));
	});

program
	.command("validate <paths...>")
	.helpGroup(HELP_GROUPS.documents)
	.description(
		"Check .md/.mdx files for syntax errors, document rule violations, unknown components and props",
	)
	.option("--json", "print one result per file as JSON")
	.action(async (paths: string[], opts: { json?: boolean }) => {
		let registry;
		try {
			registry = loadRegistry();
		} catch (error) {
			console.error((error as Error).message);
			process.exitCode = 1;
			return;
		}
		printOutcome(
			await runValidate(paths, opts, {
				registry,
				server: liveServerFrom(new ServerRegistry()),
				cwd: process.cwd(),
				home: os.homedir(),
			}),
		);
	});

program
	.command("search <query>")
	.helpGroup(HELP_GROUPS.documents)
	.description("Full-text search the documents under the roots")
	.option("--json", "print the results as JSON")
	.action(async (query: string, opts: { json?: boolean }) => {
		printOutcome(await runSearch(query, opts, { server: liveServerFrom(new ServerRegistry()) }));
	});

program
	.command("open <path>")
	.helpGroup(HELP_GROUPS.documents)
	.description(
		"Show a document on a paired device: the one --device-id names, or, at a terminal without it, the connected paired device you choose with fzf. Without a terminal, --device-id is required",
	)
	.option(
		"--device-id <id>",
		"the paired device to show it on (ids from `mdxserve devices list` or `mdxserve devices pick`)",
	)
	.option("--json", "print the outcome as JSON")
	.action(async (target: string, opts: { deviceId?: string; json?: boolean }) => {
		printOutcome(
			await runOpen(target, opts, {
				server: liveServerFrom(new ServerRegistry()),
				cwd: process.cwd(),
				home: os.homedir(),
				open: defaultDocumentOpener(),
				terminal: Boolean(process.stdin.isTTY && process.stderr.isTTY),
				picker: runPicker,
			}),
		);
	});

program
	.command("docs [dir]")
	.helpGroup(HELP_GROUPS.documents)
	.description("List the documents under the roots, or under one folder")
	.option("--depth <n>", "how many levels deep to list (1 to 8)", "8")
	.option("--json", "print the tree as JSON")
	.action(async (dir: string | undefined, opts: { depth: string; json?: boolean }) => {
		printOutcome(
			await runDocs(dir, opts, {
				server: liveServerFrom(new ServerRegistry()),
				cwd: process.cwd(),
				home: os.homedir(),
			}),
		);
	});

program
	.command("status")
	.helpGroup(HELP_GROUPS.server)
	.description("Show the running server's pid, port, and roots")
	.option("--json", "print the server record as JSON")
	.action((opts: { json?: boolean }) => {
		const serverRegistry = new ServerRegistry();
		const record = serverRegistry.current();
		if (!record) {
			console.error(NOT_RUNNING);
			process.exitCode = 1;
			return;
		}

		if (opts.json) {
			console.log(JSON.stringify(record, null, 2));
			return;
		}

		console.log(`pid:   ${record.pid}`);
		console.log(`port:  ${record.port}`);
		console.log(`url:   ${serverBaseUrl(record)}`);
		console.log("roots:");
		if (record.roots.length === 0) {
			console.log("  (none)");
		} else {
			for (const dir of record.roots) console.log(`  ${dir}`);
		}
	});

/** `mdxserve devices pair`, which `mdxserve pair` is a second name for: both get this command. */
function addPairCommand(parent: Command): Command {
	return parent
		.command("pair")
		.description(
			"Pair a browser or device with the running server: prints a QR code and a link that work once, for 10 minutes",
		)
		.option("--open", "open the link in this computer's default browser instead of printing it")
		.option("--lan", "use the LAN address even when there is a tailnet one")
		.option("--force", "print the code even when the terminal looks too small for it")
		.option("--origin <url>", "the origin the link names, e.g. a reverse proxy's")
		.option("--name <label>", "what `mdxserve devices list` calls the device")
		.option("--no-wait", "print the link and exit without waiting for the device")
		.option("--json", "print { url, sessionId, expiresInSeconds } and exit")
		.action(
			async (opts: {
				open?: boolean;
				origin?: string;
				lan?: boolean;
				force?: boolean;
				name?: string;
				wait: boolean;
				json?: boolean;
			}) => {
				const serverRegistry = new ServerRegistry();
				printOutcome(
					await runPair(opts, {
						server: liveServerFrom(serverRegistry),
						record: () => serverRegistry.current(),
						interfaces: os.networkInterfaces(),
						terminal: process.stdout.isTTY
							? { columns: process.stdout.columns, rows: process.stdout.rows }
							: undefined,
						color: process.stdout.isTTY === true && !("NO_COLOR" in process.env),
						open: defaultBrowserOpener(),
						write: (line) => console.log(line),
						sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
						now: () => Date.now(),
					}),
				);
			},
		);
}

addPairCommand(program)
	.helpGroup(HELP_GROUPS.devices)
	.summary("Pair a browser or device with the running server (same as `devices pair`)");

const devices = program
	.command("devices")
	.helpGroup(HELP_GROUPS.devices)
	.description("Manage the browsers and devices paired with the running server");

addPairCommand(devices);

devices
	.command("list")
	.description("List the devices and browsers paired with the running server")
	.option("--json", "print the list as JSON")
	.option("--connected", "list only the devices connected now")
	.action(async (opts: { json?: boolean; connected?: boolean }) => {
		printOutcome(await runDevices(opts, { server: liveServerFrom(new ServerRegistry()) }));
	});

devices
	.command("pick")
	.description(
		"Choose a paired device with fzf (type part of its name or address) and print its id, for --device-id",
	)
	.option("--connected", "choose among the devices connected now")
	.action(async (opts: { connected?: boolean }) => {
		printOutcome(
			await runDevicesPick(opts, {
				server: liveServerFrom(new ServerRegistry()),
				picker: runPicker,
			}),
		);
	});

devices
	.command("unpair [ids...]")
	.description(
		"End the pairing of one or more devices (ids from `mdxserve devices list`), or of every device",
	)
	.option("--all", "unpair every device and browser")
	.action(async (ids: string[], opts: { all?: boolean }) => {
		printOutcome(await runUnpair(ids, opts, { server: liveServerFrom(new ServerRegistry()) }));
	});

devices
	.command("rotate-key")
	.description("Replace the signing key; every device and browser must pair again")
	.action(async () => {
		const home = mdxserveHome();
		printOutcome(
			await runRotateKey({
				server: liveServerFrom(new ServerRegistry()),
				lock: new ServerLock(),
				offline: async () => {
					const config = homeConfig();
					const loaded = config.load();
					if (loaded.kind !== "ok") return loaded;
					const serverId = readServerId(config);
					if (serverId === undefined) {
						return {
							kind: "error",
							message: "no server has started here yet, so there is no key to replace",
						};
					}
					return rotateOffline({
						serverId,
						platform: process.platform,
						env: process.env,
						stores: (mode) => ({
							keychain: keychainStore(),
							file: keyFileStore(home, keyFileName(mode)),
						}),
						pairedDevices: pairedDeviceFileStore(home, (line) => console.error(line)),
					});
				},
			}),
		);
	});

const components = program
	.command("components")
	.helpGroup(HELP_GROUPS.documents)
	.description("Inspect the builtin component registry");

components
	.command("search [query]")
	.description("Search builtin components by name, description, or prop")
	.option("--json", "print matches as JSON")
	.action((query: string | undefined, opts: { json?: boolean }) => {
		let registry;
		try {
			registry = loadRegistry();
		} catch (error) {
			console.error((error as Error).message);
			process.exitCode = 1;
			return;
		}

		const matches = new ComponentsService(registry).list(query);

		if (opts.json) {
			console.log(JSON.stringify(matches, null, 2));
			return;
		}

		if (matches.length === 0) {
			console.error(`No components match "${query ?? ""}".`);
			return;
		}

		console.log(formatComponentTable(matches));
	});

components
	.command("show <name>")
	.description("Show details for a builtin component")
	.option("--json", "print the raw registry entry as JSON")
	.action((name: string, opts: { json?: boolean }) => {
		let registry;
		try {
			registry = loadRegistry();
		} catch (error) {
			console.error((error as Error).message);
			process.exitCode = 1;
			return;
		}

		const componentsService = new ComponentsService(registry);
		const entry = componentsService.find(name);

		if (!entry) {
			console.error(`Unknown component "${name}".`);
			const suggestions = componentsService.suggest(name);
			if (suggestions.length > 0) {
				console.error(`Did you mean: ${suggestions.join(", ")}?`);
			}
			process.exitCode = 1;
			return;
		}

		if (opts.json) {
			console.log(JSON.stringify(entry, null, 2));
			return;
		}

		console.log(formatComponent(entry));
	});

const cache = program
	.command("cache")
	.helpGroup(HELP_GROUPS.setup)
	.description("Manage the cache folder (~/.cache/mdxserve/)");

cache
	.command("clean")
	.description(
		"Delete the cache folder that older releases filled; the server no longer writes to it",
	)
	.action(() => {
		const removed = cleanCache();
		console.log(removed ? `Removed ${getCacheHome()}` : `Nothing to clean at ${getCacheHome()}`);
	});

const configCommand = program
	.command("config")
	.helpGroup(HELP_GROUPS.setup)
	.description(
		"Read and change the server settings in config.json; a running server picks up a change",
	);

configCommand
	.command("list")
	.description(
		"Print every setting, its value and whether it was set, is the default or was detected",
	)
	.option("--json", "print { key: { value, source } } as JSON")
	.action(async (opts: { json?: boolean }) => {
		printOutcome(
			await runConfigList(opts, { config: homeConfig(), agents: localDiagramAgentPort() }),
		);
	});

configCommand
	.command("get <key>")
	.description("Print one setting's value")
	.action(async (key: string) => {
		printOutcome(
			await runConfigGet(key, { config: homeConfig(), agents: localDiagramAgentPort() }),
		);
	});

configCommand
	.command("set <key> <value>")
	.description(
		"Change one setting: defaultAuthMode, updateNotifier.enabled, diagrams.agent, diagrams.models.codex or diagrams.models.claude",
	)
	.action((key: string, value: string) => {
		printOutcome(
			runConfigSet(key, value, { config: homeConfig(), agents: localDiagramAgentPort() }),
		);
	});

configCommand
	.command("unset <key>")
	.description("Remove one setting from config.json, so its default (or detection) applies again")
	.action((key: string) => {
		printOutcome(runConfigUnset(key, { config: homeConfig(), agents: localDiagramAgentPort() }));
	});

program
	.command("setup")
	.helpGroup(HELP_GROUPS.setup)
	.summary("Install the mdxserve skills, pick a diagram agent, and offer to start the server")
	.description(
		"Install the mdxserve skills (writing documents, running the server) with `npx skills add`, which asks which skills and agents in a terminal; remove the MCP registration earlier versions created; pick a diagram agent; offer to start the server under oxmgr when none runs; and offer to add ./docs and Claude Code's and Codex's plans folders. Safe to re-run; re-run after upgrading.",
	)
	.action(async () => {
		const interactive = process.stdin.isTTY === true && process.stdout.isTTY === true;
		console.log("==> Installing skills");
		const service = new SetupService({
			pkgRoot: getPackageRoot(),
			runner: zxCommandRunner(),
		});
		const result = await service.run({ interactive });
		if (result.kind === "error") {
			console.error(`mdxserve: ${result.message}`);
			process.exitCode = 1;
			return;
		}
		if (result.skills === "none") console.log("no skills shipped with this install, skipping");
		console.log("==> Removing the old MCP registration");
		if (result.cleanups.every((cleanup) => cleanup.status === "not-installed")) {
			console.log("no claude/codex CLI found");
		}
		for (const cleanup of result.cleanups) {
			if (cleanup.status === "removed") console.log(`removed from ${cleanup.client}`);
			else if (cleanup.status === "absent")
				console.log(`nothing registered with ${cleanup.client}`);
			else console.log(`${cleanup.client} not found, skipping`);
		}
		const prompter = terminalPrompter();
		const print = (line: string) => console.log(line);
		try {
			await setupDiagrams(service, { interactive, prompter, print });
		} catch (error) {
			console.error(error instanceof Error ? error.message : "Diagram setup failed");
			process.exitCode = 1;
		}
		const server = liveServerFrom(new ServerRegistry());
		const printError = (line: string) => console.error(line);
		await offerServer({
			service,
			server,
			interactive,
			prompter,
			sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
			print,
			printError,
		});
		const offered = await offerFolders({
			server,
			cwd: process.cwd(),
			home: os.homedir(),
			interactive,
			prompter,
			resolveDirectory,
			print,
			printError,
		});
		if (!offered.ok) process.exitCode = 1;
	});

/**
 * A command that moved under `devices`: hidden from the help, it runs nothing and says what to
 * run instead, with the arguments it was given. Installed apps and older docs still name it.
 */
function addMovedCommand(moved: string, replacement: string): void {
	const [name, ...subcommand] = moved.split(" ");
	program
		.command(`${name} [args...]`, { hidden: true })
		.allowUnknownOption()
		.helpOption(false)
		.action((_args: string[], _opts: unknown, command: Command) => {
			// What followed the old name: `auth rotate-key` loses its `rotate-key`.
			const rest = command.args.slice(
				subcommand.every((word, index) => command.args[index] === word) ? subcommand.length : 0,
			);
			console.error(
				`mdxserve: \`mdxserve ${moved}\` is now \`mdxserve ${replacement}\`. Run: ${["mdxserve", replacement, ...rest].join(" ")}`,
			);
			process.exitCode = 1;
		});
}

addMovedCommand("unpair", "devices unpair");
addMovedCommand("auth rotate-key", "devices rotate-key");

// The built-in `help` command takes the group that is the default when it is created. Set after
// every subcommand exists, because a subcommand created later would inherit the grouped command.
program.commandsGroup(HELP_GROUPS.setup).helpCommand(true);
program.addHelpText("after", helpExamples());

if (process.argv.includes("--no-update-notifier")) {
	console.error(REMOVED_UPDATE_NOTIFIER_FLAG);
	process.exit(1);
}
await notifyAboutUpdates();
await program.parseAsync(process.argv);
