import { DiagramsService } from "../diagrams/service.js";
import { ConfigService } from "../config/service.js";
import { localDiagramAgentPort } from "../diagrams/adapters/agents.js";
import { normalizeDiagramImage } from "../diagrams/adapters/image.js";
import { validateDiagram } from "../diagrams/adapters/validate.js";
import http from "node:http";
import path from "node:path";
import os from "node:os";
import { watch } from "chokidar";
import { getPackageRoot, readMermaidVersion, readPackageVersion } from "../infra/pkg.js";
import { isWatchIgnored, signalFileChanges } from "./watch-signals.js";
import { handleWatchErrors } from "./watch-errors.js";
import { loadShellTemplate } from "./shell.js";
import { liveUpdatePeerCheck } from "./host.js";
import { HostCheckService } from "../host-check/service.js";
import { parseAllowHost } from "../host-check/allowlist.js";
import type { ParsedHost } from "../host-check/host-header.js";
import { announceTailscale, serverTailnetHosts } from "../tailscale/startup.js";
import { attachLiveUpdates } from "../live-update/server.js";
import { loadRegistry } from "../components/registry.js";
import type { RootInfo } from "../roots/root-info.js";
import { RootsService } from "../roots/service.js";
import { ServerRegistry, mdxserveHome } from "../servers/server-registry.js";
import { resolveBindPermissions, type PermissionMode } from "../servers/bind-host.js";
import { serverBaseUrl } from "../servers/remote.js";
import { lanAddress } from "../discovery/addresses.js";
import { ServerLock } from "../servers/server-lock.js";
import { DocCache } from "../docs/doc-cache.js";
import { SearchService } from "../search/service.js";
import { DocsService } from "../docs/service.js";
import { ApiSpecsService } from "../api-specs/service.js";
import { HighlightingService } from "../highlighting/service.js";
import { DocumentService } from "../document/service.js";
import { assetUrl } from "../assets/url.js";
import { handleRequest } from "./server.js";
import { defaultServerName, parseServerName } from "../server-info/name.js";
import { readOrCreateServerId } from "../server-info/server-id.js";
import { ServerInfoService } from "../server-info/service.js";
import { DiscoveryService } from "../discovery/service.js";
import { mdnsPublisher } from "../discovery/adapters/mdns-publisher.js";
import { discoveryReport } from "../discovery/startup.js";
import { listenerHost } from "../discovery/advert.js";
import type { TailnetAddress } from "../tailscale/serve-config.js";
import type { AuthMode } from "@mdxserve/shared/auth-mode";
import { openAuth, parseAuthMode, keyFileName, type KeyStores } from "../auth/open.js";
import { keychainStore } from "../auth/adapters/keychain.js";
import { keyFileStore } from "../auth/adapters/key-file.js";
import { authModeFile } from "../auth/auth-mode-file.js";
import { pairedDeviceFileStore } from "../auth/paired-device-file.js";
import { cliCredentialFile } from "../auth/adapters/cli-credential.js";
import { hashSecret, newCliCredential } from "../auth/secrets.js";
import { cookieNames, readSocketCredential } from "./credentials.js";
import { pairingNotice, plainHttpWarning } from "./warnings.js";

export interface StartServerOptions {
	roots: string[];
	port: number;
	host: string;
	dangerousAllowNetwork?: boolean;
	permissions?: string;
	/** False (`--no-tailscale`) skips Tailscale detection, the tailnet hosts and their output. */
	tailscale?: boolean;
	/** `--name`: what apps call this server. Defaults to the hostname (`defaultServerName`). */
	name?: string;
	/** False (`--no-advertise`) never puts the server on the local network with Bonjour. */
	advertise?: boolean;
	/** `--allow-host`: names this server answers besides the ones it finds itself. */
	allowHosts?: string[];
	/**
	 * `--auth`: `code` or `open`. Left out it is `open`, for tests and embedders that build their
	 * own server; the CLI's `serve` passes `--auth`, else `defaultAuthMode` from the config.
	 */
	auth?: string;
	/** Where the signing key is kept; tests pass memory stores. */
	keyStores?: (mode: AuthMode) => KeyStores;
}

/** How often expired pairings and paired devices are dropped from the list. */
const AUTH_PRUNE_MS = 60_000;

/** What the banner says about the auth mode. */
interface BannerAuth {
	mode: AuthMode;
	paired?: number;
	keyLocation?: string;
}

/** How often the advert is checked against the machine's network interfaces (Wi-Fi changes). */
const ADVERT_POLL_MS = 10_000;
/** How long shutdown waits for the advert's goodbye packets. */
const ADVERT_STOP_MS = 1000;

/** @internal Exported for its tests. */
export function printBanner(
	port: number,
	host: string,
	fallbackUsed: boolean,
	rootInfos: RootInfo[],
	permissions: PermissionMode = "full",
	auth: BannerAuth = { mode: "open" },
): void {
	const localUrl = serverBaseUrl({ host, port });
	const ip = lanAddress(host, os.networkInterfaces());
	const networkUrl = ip ? serverBaseUrl({ host: ip, port }) : undefined;

	const lines = ["mdxserve", "", `- Local:    ${localUrl}`];
	if (networkUrl) lines.push(`- Network:  ${networkUrl}`);
	lines.push(`- Permissions: ${permissions}`);
	lines.push(`- Auth:     ${auth.mode} (${auth.paired ?? 0} paired)`);
	if (auth.keyLocation) lines.push(`- Key:      ${auth.keyLocation}`);
	lines.push(`- API:      ${localUrl}/__mdxserve/trpc`);
	lines.push("");
	if (rootInfos.length === 0) {
		lines.push("- (no roots yet; run `mdxserve roots add <dir>`)");
	} else {
		for (const rootInfo of rootInfos) {
			lines.push(`- ${rootInfo.name}: ${localUrl}${rootInfo.dir}/`);
		}
	}
	if (fallbackUsed) lines.push("", "(port was in use; fell back to a free port)");
	if (auth.mode === "code")
		lines.push("", "Pair this computer's browser: mdxserve devices pair --open");

	const width = Math.max(...lines.map((line) => line.length)) + 2;
	const border = "─".repeat(width);
	console.log(`\n  ┌${border}┐`);
	for (const line of lines) {
		console.log(`  │ ${line.padEnd(width - 1)}│`);
	}
	console.log(`  └${border}┘\n`);
}

function listenWithFallback(server: http.Server, port: number, host: string): Promise<number> {
	return new Promise((resolve, reject) => {
		function tryListen(candidatePort: number): void {
			const onError = (err: NodeJS.ErrnoException) => {
				if (err.code === "EADDRINUSE" && candidatePort !== 0) {
					server.removeListener("error", onError);
					tryListen(0);
					return;
				}
				server.removeListener("error", onError);
				reject(err);
			};
			server.once("error", onError);
			server.listen(candidatePort, host, () => {
				server.removeListener("error", onError);
				const address = server.address();
				resolve(address && typeof address === "object" ? address.port : candidatePort);
			});
		}
		tryListen(port);
	});
}

export type StartOutcome =
	| { kind: "ok" }
	/** Another `mdxserve serve` holds the lock; `port`/`host` are unknown while it is still starting up. */
	| { kind: "already-running"; pid: number; port?: number; host?: string }
	| { kind: "error"; message: string };

export async function startServer(options: StartServerOptions): Promise<StartOutcome> {
	const { roots } = options;
	const bind = resolveBindPermissions(
		options.host,
		options.permissions,
		options.dangerousAllowNetwork,
	);
	if (bind.kind !== "ok") return bind;
	const { host, permissions } = bind;
	const restricted = permissions === "restricted";
	if (restricted && roots.length !== 1) {
		return {
			kind: "error",
			message: "restricted permissions require exactly one explicit -w directory",
		};
	}
	const named =
		options.name === undefined
			? { kind: "ok" as const, name: defaultServerName(os.hostname()) }
			: parseServerName(options.name);
	if (named.kind !== "ok") return named;
	const authMode = parseAuthMode(options.auth);
	if (authMode.kind !== "ok") return authMode;
	const allowHosts: ParsedHost[] = [];
	for (const value of options.allowHosts ?? []) {
		const parsed = parseAllowHost(value);
		if (parsed.kind !== "ok") return { kind: "error", message: parsed.message };
		allowHosts.push(parsed.host);
	}

	// One server per user: take the lock before anything expensive (and before
	// loadRegistry, so this path is testable without a build). A held lock is
	// the normal "you already have one running" case, not a failure of ours.
	const lock = new ServerLock();
	const serverRegistry = new ServerRegistry();
	const acquired = lock.acquire();
	if (acquired.kind === "held") {
		if (restricted) {
			return {
				kind: "error",
				message:
					"restricted permissions cannot reuse an existing mdxserve server; use a separate MDXSERVE_HOME",
			};
		}
		const running = serverRegistry.current();
		return { kind: "already-running", pid: acquired.pid, port: running?.port, host: running?.host };
	}
	if (acquired.kind === "error") return { kind: "error", message: acquired.message };

	// Per-process state, under the lock: the config. A file that is not valid stops the start.
	const config = new ConfigService(path.join(mdxserveHome(), "config.json"));
	const loaded = config.load();
	if (loaded.kind !== "ok") {
		lock.release();
		return loaded;
	}

	// Under the lock, so no other server writes the config while the id is created. A
	// restricted server keeps an id too: apps tell servers apart by it.
	const serverId = readOrCreateServerId(config);
	if (serverId.kind !== "ok") {
		lock.release();
		return serverId;
	}

	// Per-process state, under the lock: the auth mode's key and paired devices. A key that no
	// store can hold stops the start (K9).
	// The credential CLI verbs present (Q6 as decided), in both modes, new at every start and
	// deleted on a clean exit. The server keeps only its hash.
	const cliCredential = cliCredentialFile(mdxserveHome());
	const secret = newCliCredential();
	const written = cliCredential.write(secret);
	if (written.kind !== "ok") {
		lock.release();
		return { kind: "error", message: written.message };
	}
	const cliCredentialHash = hashSecret(secret);
	const opened = await openAuth({
		mode: authMode.mode,
		serverId: serverId.id,
		platform: process.platform,
		env: process.env,
		stores:
			options.keyStores ??
			((mode) => ({
				keychain: keychainStore(),
				file: keyFileStore(mdxserveHome(), keyFileName(mode)),
			})),
		pairedDevices: pairedDeviceFileStore(mdxserveHome(), (line) => console.error(line)),
		authModeRecord: authModeFile(mdxserveHome()),
		cliCredentialHash,
		log: (line) => console.error(line),
	});
	if (opened.kind === "error") {
		cliCredential.remove();
		lock.release();
		return opened;
	}
	const { auth } = opened;
	for (const warning of opened.warnings) console.error(warning);
	const authPrune = setInterval(() => auth.prune(), AUTH_PRUNE_MS);
	authPrune.unref();

	// Per-process state: the one mutable set of directories this server
	// serves. Restore the configured roots and persist explicit startup additions;
	// root procedures and external config edits share the same change listeners.
	const rootsService = new RootsService(
		process.cwd(),
		os.homedir(),
		[],
		restricted ? undefined : config,
	);
	const initialized = await rootsService.initialize(roots);
	if (initialized.kind !== "ok") {
		clearInterval(authPrune);
		cliCredential.remove();
		lock.release();
		return { kind: "error", message: initialized.message };
	}

	// Let a missing dist/registry.json or dist/client (i.e. "run yarn build"
	// first) propagate and fail startup fast, rather than only failing the
	// first CLI call or page load.
	const registry = loadRegistry();
	const clientDir = path.join(getPackageRoot(), "dist", "client");
	const client = { dir: clientDir, template: loadShellTemplate(clientDir) };

	// Per-process state: Shiki, its loaded grammars and the token cache, for clients
	// that ask getDocument for highlighting.
	const docs = new DocsService(rootsService, registry, new HighlightingService());
	// Per-process state: the parsed-spec cache and which documents name which spec files.
	const apiSpecs = new ApiSpecsService(rootsService, docs, registry);
	const httpServer = http.createServer();

	// One watcher over every mounted root drives the live update signals. It
	// skips hidden, dependency, virtualenv and build trees (see isWatchIgnored)
	// and does not follow symlinks out of a root. Running out of file handles
	// or watches turns live updates off or partial, not the server (see
	// handleWatchErrors).
	const watcher = watch(
		rootsService.list().map((info) => info.dir),
		{
			ignoreInitial: true,
			followSymlinks: false,
			ignored: (changedPath) => isWatchIgnored(rootsService.list(), changedPath),
		},
	);
	const watchErrors = handleWatchErrors(watcher);

	const docCache = new DocCache();
	const search = new SearchService(docCache, new DocumentService(registry, assetUrl));
	const diagrams = restricted
		? undefined
		: new DiagramsService(config, localDiagramAgentPort(), validateDiagram, normalizeDiagramImage);
	const diagramWatch = diagrams ? setInterval(() => diagrams.stopIfDisabled(), 1000) : undefined;
	diagramWatch?.unref();
	httpServer.once("close", () => {
		if (diagramWatch) clearInterval(diagramWatch);
		diagrams?.dispose();
	});

	// Per-process state: the `Host` values `tailscale serve` publishes this
	// server under. Detection needs the port, so it waits for the listener.
	let endpoint: { port: number; boundHost: string } | undefined;
	const tailnetHosts =
		options.tailscale === false
			? undefined
			: serverTailnetHosts(() => endpoint, process.platform, process.env);

	// Per-process state: the hosts this server answers, checked on every request and on the
	// live update handshake. The listener's address is known once it listens.
	let listenAddress: string | undefined;
	const hostCheck = new HostCheckService({
		bindHost: host,
		listenAddress: () => listenAddress,
		interfaces: () => os.networkInterfaces(),
		machineHostname: () => os.hostname(),
		serverId: serverId.id,
		tailnet: tailnetHosts,
		allowHosts,
	});

	// Per-process state: what this server is, however it is reached.
	const serverInfo = new ServerInfoService(
		{
			id: serverId.id,
			name: named.name,
			version: readPackageVersion(),
			permissions,
			mermaidVersion: readMermaidVersion(),
			auth: authMode.mode,
		},
		tailnetHosts,
	);

	httpServer.on("request", (req, res) => {
		handleRequest(req, res, {
			roots: rootsService,
			registry,
			client,
			docCache,
			search,
			docs,
			apiSpecs,
			diagrams,
			permissions,
			serverInfo,
			hostCheck,
			auth,
			tailnetHosts,
			// Assigned below, before the server listens, so every request sees it.
			deviceConnections: liveUpdates,
		}).catch((error) => {
			console.error(error);
			if (!res.headersSent) {
				res.statusCode = 500;
				res.end("Internal Server Error");
			}
		});
	});

	// After the request listener: engine.io takes over the listeners already
	// registered and forwards every request outside its own path to them.
	const names = cookieNames(serverId.id);
	const liveUpdates = attachLiveUpdates(httpServer, {
		docs,
		permissions,
		acceptsPeer: liveUpdatePeerCheck(hostCheck),
		auth: {
			// The app sends its token in the handshake; a browser sends its cookie. A CLI credential
			// never opens a socket.
			authenticate: (req, handshakeToken) =>
				auth.authenticate(readSocketCredential(req, handshakeToken, names), { sameMachine: false }),
			onPairedDeviceEnded: (listener) => auth.onPairedDeviceEnded(listener),
		},
	});

	// Auto-refresh open listings and docs.
	const stopFileSignals = signalFileChanges(
		watcher,
		() => rootsService.list(),
		liveUpdates,
		(changedPath) => apiSpecs.documentsNaming(changedPath),
	);

	// Move the watcher with the mounted set. By the time this runs the set has
	// already changed, so nothing in here may reject: a failure would surface
	// as an error on a mutation that did succeed, and a retry would then read
	// as "already mounted". Each step is best-effort and logged; the registry
	// write and the socket broadcast are independent of the watcher and of
	// each other.
	rootsService.onChange(async ({ added, removed, roots: mountedRoots }) => {
		const dirs = mountedRoots.map((info) => info.dir);
		try {
			if (!watchErrors.stopped()) {
				if (removed.length > 0) watcher.unwatch(removed);
				if (added.length > 0) watcher.add(added);
			}
		} catch (error) {
			console.error(error);
		}
		serverRegistry.updateRoots(process.pid, dirs);
		try {
			liveUpdates.rootsChanged();
		} catch (error) {
			console.error(error);
		}
	});

	const logConfigError = (message: string) => console.error(`mdxserve: ${message}`);
	const stopRootsFollow = rootsService.followConfig(logConfigError);

	const actualPort = await listenWithFallback(httpServer, options.port, host);
	// Once listening: the config's watch (an invalid edit keeps the last valid config, logged
	// once), and diagram agent detection, which is not awaited (S9).
	const stopConfigWatch = config.watch(logConfigError);
	if (diagrams) {
		void diagrams.detect();
		// An agent unset while running is detected then, not at the next start.
		config.onChange(() => void diagrams.detect());
	}
	printBanner(actualPort, host, actualPort !== options.port, rootsService.list(), permissions, {
		mode: authMode.mode,
		paired: auth.activeCount(),
		keyLocation: opened.location,
	});
	const networkWarning = [
		...plainHttpWarning(host, actualPort),
		...pairingNotice(authMode.mode, permissions),
	];
	if (networkWarning.length > 0) console.error(networkWarning.join("\n"));
	serverRegistry.register({
		port: actualPort,
		pid: process.pid,
		host,
		roots: rootsService.list().map((info) => info.dir),
	});

	// Not awaited: the server is already listening, and a slow or broken CLI
	// must not hold up startup. A missing or stopped Tailscale prints nothing.
	endpoint = { port: actualPort, boundHost: host };
	if (tailnetHosts) {
		void announceTailscale(tailnetHosts, {
			port: actualPort,
			boundHost: host,
			permissions,
			auth: authMode.mode,
			debug: Boolean(process.env.MDXSERVE_DEBUG),
		});
	}

	// Per-process state: whether the Bonjour advert is out. It never changes what the HTTP
	// server listens on. Synced once the tailnet addresses are known, and again whenever the
	// network interfaces change; a failure is printed and the server carries on (D12).
	const discovery = options.advertise === false ? undefined : new DiscoveryService(mdnsPublisher());
	let tailnetAddresses: TailnetAddress[] = [];
	const advertIdentity = { id: serverId.id, name: named.name };
	const listening = httpServer.address();
	listenAddress =
		listening !== null && typeof listening === "object" ? listening.address : undefined;
	const advertBoundHost = listenerHost(host, listenAddress);
	const advertAuth = authMode.mode;
	async function syncDiscovery(): Promise<void> {
		if (!discovery) return;
		const result = await discovery.sync({
			identity: advertIdentity,
			boundHost: advertBoundHost,
			port: actualPort,
			tailnetAddresses,
			interfaces: os.networkInterfaces(),
		});
		const lines = discoveryReport(result, permissions, advertAuth);
		if (lines.length > 0) console.error(lines.join("\n"));
	}
	const advertPoll = discovery
		? setInterval(() => void syncDiscovery(), ADVERT_POLL_MS)
		: undefined;
	advertPoll?.unref();
	if (discovery) {
		void (tailnetHosts ? tailnetHosts.detect() : Promise.resolve(undefined)).then((detection) => {
			if (detection?.kind === "running") tailnetAddresses = detection.addresses;
			return syncDiscovery();
		});
	}

	// Both are idempotent and synchronous, so they are safe to repeat from the
	// `exit` handler — the only hook that still runs after an uncaught throw.
	function releaseInstance(): void {
		cliCredential.remove();
		stopConfigWatch();
		stopRootsFollow();
		serverRegistry.unregister(process.pid);
		lock.release();
	}
	process.on("exit", releaseInstance);

	let shuttingDown = false;
	async function shutdown(): Promise<void> {
		if (shuttingDown) return;
		shuttingDown = true;
		clearInterval(authPrune);
		if (diagramWatch) clearInterval(diagramWatch);
		diagrams?.dispose();
		console.log("\n  Shutting down…");
		if (advertPoll) clearInterval(advertPoll);
		try {
			if (discovery) {
				await Promise.race([
					discovery.stop(),
					new Promise((resolve) => setTimeout(resolve, ADVERT_STOP_MS).unref()),
				]);
			}
			stopConfigWatch();
			stopFileSignals();
			liveUpdates.close();
			await watcher.close();
		} finally {
			// The lock and registry row stay ours until the listener has actually
			// let go of the port: a process manager restarting mdxserve during
			// teardown must find the lock still held (and wait/retry) rather than
			// acquire it, hit EADDRINUSE on the configured port, and silently fall
			// back to a random one. The `exit` handler above covers the 1s timeout.
			httpServer.close(() => {
				releaseInstance();
				process.exit(0);
			});
			setTimeout(() => process.exit(0), 1000).unref();
		}
	}

	process.on("SIGINT", () => {
		void shutdown();
	});
	process.on("SIGTERM", () => {
		void shutdown();
	});

	return { kind: "ok" };
}
