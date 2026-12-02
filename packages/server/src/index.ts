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
import { runDocument } from "./cli/document.js";
import { runSearch } from "./cli/search.js";
import { runDocs } from "./cli/docs.js";
import { runRootsAdd, runRootsList, runRootsRemove } from "./cli/roots.js";
import { getPackageRoot } from "./infra/pkg.js";
import { SetupService } from "./setup/service.js";
import { zxCommandRunner } from "./setup/runner.js";
import { notifyAboutUpdates } from "./cli/updates.js";
import { runPair } from "./cli/pair.js";
import { runDevices, runUnpair } from "./cli/devices.js";
import { runRotateKey } from "./cli/rotate-key.js";
import { defaultBrowserOpener } from "./cli/open-browser.js";
import { mdxserveHome } from "./servers/server-registry.js";
import { ServerLock } from "./servers/server-lock.js";
import { readServerId } from "./server-info/server-id.js";
import { rotateOffline } from "./auth/open.js";
import { keychainStore } from "./auth/adapters/keychain.js";
import { keyFileStore } from "./auth/adapters/key-file.js";
import { pairedDeviceFileStore } from "./auth/paired-device-file.js";

const program = new Command();

const NOT_RUNNING = `mdxserve: ${NO_SERVER_MESSAGE}`;

program
	.name("mdxserve")
	.option("--no-update-notifier", "disable update checks and notifications")
	.description("Serve a directory of Markdown/MDX files, like `serve` but for docs")
	.version(readPackageVersion());

program
	.command("serve", { isDefault: true })
	.description(
		"Start the server; mount folders with -w (repeatable) or later with `mdxserve roots add <dir>`",
	)
	.option("-p, --port <n>", "port to listen on", "4040")
	.option(
		"--host <host>",
		"host to bind to (non-loopback defaults to restricted permissions)",
		"127.0.0.1",
	)
	.option("--dangerous-allow-network", "allow --permissions full on a non-loopback interface")
	.option("--permissions <mode>", "access mode: full or restricted (default depends on host)")
	.option(
		"-w, --watch <dir>",
		"serve this directory (repeatable)",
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
		"who may read: jwt requires pairing each browser and phone with `mdxserve pair`; none: anyone who can reach the server reads it",
		"jwt",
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
				auth: opts.auth,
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

const roots = program.command("roots").description("Manage the folders the running server serves");

roots
	.command("add <dirs...>")
	.description("Mount one or more directories on the running server")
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
	.description("Unmount one or more directories from the running server")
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
	.description("List the folders the running server serves")
	.option("--json", "print the result as JSON")
	.action(async (opts: { json?: boolean }) => {
		printOutcome(await runRootsList(opts, { server: liveServerFrom(new ServerRegistry()) }));
	});

program
	.command("validate <paths...>")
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
	.command("document <file>")
	.description("Print a .md/.mdx file as the JSON document tree a client renders")
	.option("--json", "print the whole tree as JSON (without it, the table of contents and anchors)")
	.action(async (file: string, opts: { json?: boolean }) => {
		let registry;
		try {
			registry = loadRegistry();
		} catch (error) {
			console.error((error as Error).message);
			process.exitCode = 1;
			return;
		}
		printOutcome(
			await runDocument(file, opts, { registry, cwd: process.cwd(), home: os.homedir() }),
		);
	});

program
	.command("search <query>")
	.description("Full-text search the docs under the served folders")
	.option("--json", "print the results as JSON")
	.action(async (query: string, opts: { json?: boolean }) => {
		printOutcome(await runSearch(query, opts, { server: liveServerFrom(new ServerRegistry()) }));
	});

program
	.command("docs [dir]")
	.description("List the tree of docs under the served folders, or under one directory")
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
	.description("Show the running server's pid, port, and served folders")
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

program
	.command("pair")
	.description(
		"Pair a browser or device with the running server: prints a QR code and a link that work once, for 10 minutes",
	)
	.option("--open", "open the link in this computer's default browser instead of printing it")
	.option("--lan", "use the LAN address even when there is a tailnet one")
	.option("--force", "print the code even when the terminal looks too small for it")
	.option("--origin <url>", "the origin the link names, e.g. a reverse proxy's")
	.option("--name <label>", "what `mdxserve devices` calls the device")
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

program
	.command("devices")
	.description("List the devices and browsers paired with the running server")
	.option("--json", "print the list as JSON")
	.action(async (opts: { json?: boolean }) => {
		printOutcome(await runDevices(opts, { server: liveServerFrom(new ServerRegistry()) }));
	});

program
	.command("unpair [ids...]")
	.description(
		"End the pairing of one or more devices (ids from `mdxserve devices`), or of every device",
	)
	.option("--all", "unpair every device and browser")
	.action(async (ids: string[], opts: { all?: boolean }) => {
		printOutcome(await runUnpair(ids, opts, { server: liveServerFrom(new ServerRegistry()) }));
	});

const auth = program.command("auth").description("Manage the server's signing key");

auth
	.command("rotate-key")
	.description("Replace the signing key; every device and browser must pair again")
	.action(async () => {
		const home = mdxserveHome();
		printOutcome(
			await runRotateKey({
				server: liveServerFrom(new ServerRegistry()),
				lock: new ServerLock(),
				offline: async () => {
					const serverId = readServerId(path.join(home, "config.json"));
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
						stores: { keychain: keychainStore(), file: keyFileStore(home) },
						pairedDevices: pairedDeviceFileStore(home, (line) => console.error(line)),
					});
				},
			}),
		);
	});

const components = program
	.command("components")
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

const cache = program.command("cache").description("Manage the cache folder (~/.cache/mdxserve/)");

cache
	.command("clean")
	.description(
		"Delete the cache folder that older releases filled; the server no longer writes to it",
	)
	.action(() => {
		const removed = cleanCache();
		console.log(removed ? `Removed ${getCacheHome()}` : `Nothing to clean at ${getCacheHome()}`);
	});

program
	.command("setup")
	.description(
		"Install the mdxserve skills (writing docs, running the server) with `npx skills add`, which asks which skills and agents in a terminal; remove the MCP registration earlier versions created; pick a diagram agent; offer to start the server under oxmgr when none runs; and offer to serve ./docs and Claude Code's and Codex's plans folders. Safe to re-run; re-run after upgrading.",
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
		try {
			await setupDiagrams(service);
		} catch (error) {
			console.error(error instanceof Error ? error.message : "Diagram setup failed");
			process.exitCode = 1;
		}
		const server = liveServerFrom(new ServerRegistry());
		const prompter = terminalPrompter();
		const print = (line: string) => console.log(line);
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

await notifyAboutUpdates();
await program.parseAsync(process.argv);
