import { createTRPCClient, httpLink, isTRPCClientError } from "@trpc/client";
import type { inferRouterInputs, inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "../api/router.js";
import type { ListingRoot } from "../listing/controller.js";
import type { AddRootsOutput, ListRootsOutput, RemoveRootsOutput } from "../roots/controller.js";
import type { ServerRecord } from "./server-registry.js";
import type { ValidationResult } from "../validation/validate.js";
import type { SearchResult } from "../search/service.js";
import { pairingKindOf } from "@mdxserve/shared/auth-mode";
import { localCliCredentials, type CliCredentials } from "./cli-credentials.js";

export type RemoteOutcome<Value> =
	{ kind: "ok"; value: Value } | { kind: "error"; message: string } | { kind: "unavailable" };

type Outputs = inferRouterOutputs<AppRouter>;
type Inputs = inferRouterInputs<AppRouter>;
export type ServerInfoOutput = Outputs["getServerInfo"];
export type CreatePairingOutput = Outputs["createPairing"];
export type PairingStatusOutput = Outputs["getPairingStatus"];
export type ListSessionsOutput = Outputs["listSessions"];
export type OpenDocumentInput = Inputs["openDocument"];
export type OpenDocumentOutput = Outputs["openDocument"];

/**
 * The CLI's view of the server: proxies the CLI verbs to the single running `mdxserve serve`
 * instance, over a tRPC client (see `getServer` below), so the server's warm search index
 * and mounted roots are the single source of truth.
 * `{ kind: "unavailable" }` means no server is running, the request itself failed to reach
 * it, or the server needs a CLI credential and no signing key could be read; `validate`'s caller
 * falls back to local, static-only handling in that case.
 */
export interface Remote {
	validateDoc(absPath: string): Promise<RemoteOutcome<ValidationResult>>;
	searchDocs(query: string): Promise<RemoteOutcome<SearchResult[]>>;
	listDocs(dirPath: string | undefined, maxDepth: number): Promise<RemoteOutcome<ListingRoot[]>>;
	listRoots(): Promise<RemoteOutcome<ListRootsOutput>>;
	addRoots(dirs: string[]): Promise<RemoteOutcome<AddRootsOutput>>;
	removeRoots(dirs: string[]): Promise<RemoteOutcome<RemoveRootsOutput>>;
	serverInfo(): Promise<RemoteOutcome<ServerInfoOutput>>;
	createPairing(label: string | undefined): Promise<RemoteOutcome<CreatePairingOutput>>;
	pairingStatus(sessionId: string): Promise<RemoteOutcome<PairingStatusOutput>>;
	listSessions(): Promise<RemoteOutcome<ListSessionsOutput>>;
	revokeSessions(target: Inputs["revokeSessions"]): Promise<RemoteOutcome<{ ended: string[] }>>;
	rotateSigningKey(): Promise<RemoteOutcome<{ keyId: string }>>;
	openDocument(input: OpenDocumentInput): Promise<RemoteOutcome<OpenDocumentOutput>>;
}

/**
 * The base URL a live server is reachable at from this machine. A wildcard
 * bind address (`0.0.0.0`/`::`) only means "accept connections on any local
 * interface", not "answer to that literal address", so it's normalized to
 * loopback. An IPv6 host is bracketed the way a URL requires.
 */
export function serverBaseUrl(record: Pick<ServerRecord, "host" | "port">): string {
	const host = record.host === "0.0.0.0" || record.host === "::" ? "127.0.0.1" : record.host;
	const hostPart = host.includes(":") ? `[${host}]` : host;
	return `http://${hostPart}:${record.port}`;
}

type Client = ReturnType<typeof createTRPCClient<AppRouter>>;

/**
 * Maps a failed remote call to an outcome: a server-side `TRPCError` (e.g.
 * `NOT_FOUND`, from a `data.code` on the thrown `TRPCClientError`) becomes a
 * reportable `error`; anything else — connection refused, timeout, a
 * response that fails to parse — becomes `unavailable`, so the caller falls
 * back to the local static-only behavior instead of surfacing a confusing
 * network error.
 *
 * @internal Exported for its tests.
 */
export function toOutcome<Value>(error: unknown): RemoteOutcome<Value> {
	if (isTRPCClientError(error) && error.data?.code !== undefined) {
		return { kind: "error", message: error.message };
	}
	return { kind: "unavailable" };
}

/** What `RemoteClient` needs to reach a server. */
export interface RemoteOptions {
	credentials?: CliCredentials;
	/** Where the one "could not read the signing key" line goes. */
	warn?: (line: string) => void;
}

/**
 * A tRPC client (over `fetch`) of the single running `mdxserve serve`
 * instance, used by the CLI to back its verbs with the server's live
 * state instead of re-walking the filesystem locally. `getServer` is
 * injected by the caller — `liveServerFrom` passes `() => serverRegistry.current()`;
 * tests pass a fake. The first call to a server asks `getServerInfo` for its auth mode; in
 * modes `code` and `open` every call carries the CLI credential the server wrote
 * (`CliCredentials`). A server that reports `jwt` is a `code` server from before this change, and
 * one that reports `none` has no credential to present.
 */
export class RemoteClient implements Remote {
	private readonly clients = new Map<string, Client>();
	private readonly modes = new Map<string, Promise<string | undefined>>();
	private readonly credentials: CliCredentials;
	private readonly warn: (line: string) => void;
	private warned = false;

	constructor(
		private readonly getServer: () => ServerRecord | undefined,
		options: RemoteOptions = {},
	) {
		this.credentials = options.credentials ?? localCliCredentials();
		this.warn = options.warn ?? ((line) => console.error(line));
	}

	/** A client of `record`, presenting the CLI credential when `withCredential`. */
	private clientFor(record: ServerRecord, withCredential: boolean): Client {
		const key = `${record.host}:${record.port}:${withCredential ? "cli" : "open"}`;
		let client = this.clients.get(key);
		if (!client) {
			const credentials = this.credentials;
			client = createTRPCClient<AppRouter>({
				links: [
					httpLink({
						url: `${serverBaseUrl(record)}/__mdxserve/trpc`,
						headers: async () => {
							if (!withCredential) return {};
							const header = await credentials.header();
							return header ? { authorization: header } : {};
						},
					}),
				],
			});
			this.clients.set(key, client);
		}
		return client;
	}

	/** The server's auth mode, asked once per host and port; undefined when it did not answer. */
	private modeOf(record: ServerRecord): Promise<string | undefined> {
		const key = `${record.host}:${record.port}`;
		let mode = this.modes.get(key);
		if (!mode) {
			mode = this.clientFor(record, false)
				.getServerInfo.query()
				.then(
					(info) => info.auth ?? "none",
					// A server that answers with an error predates the procedure: it has no auth mode.
					(error: unknown) => {
						if (isTRPCClientError(error) && error.data?.code !== undefined) return "none";
						this.modes.delete(key);
						return undefined;
					},
				);
			this.modes.set(key, mode);
		}
		return mode;
	}

	private async call<Value>(
		run: (client: Client) => Promise<Value>,
	): Promise<RemoteOutcome<Value>> {
		const server = this.getServer();
		if (!server) return { kind: "unavailable" };
		const mode = await this.modeOf(server);
		if (mode === undefined) return { kind: "unavailable" };
		const credentialed = pairingKindOf(mode) !== "none";
		if (credentialed && (await this.credentials.header()) === undefined) {
			if (!this.warned) {
				this.warn(
					"mdxserve: could not read the CLI credential, so the running server was not asked",
				);
			}
			this.warned = true;
			return { kind: "unavailable" };
		}
		try {
			return { kind: "ok", value: await run(this.clientFor(server, credentialed)) };
		} catch (error) {
			return toOutcome(error);
		}
	}

	validateDoc(absPath: string): Promise<RemoteOutcome<ValidationResult>> {
		return this.call((client) => client.validateDoc.mutate({ path: absPath }));
	}

	async searchDocs(query: string): Promise<RemoteOutcome<SearchResult[]>> {
		const outcome = await this.call((client) => client.searchDocs.query({ query }));
		return outcome.kind === "ok" ? { kind: "ok", value: outcome.value.results } : outcome;
	}

	async listDocs(
		dirPath: string | undefined,
		maxDepth: number,
	): Promise<RemoteOutcome<ListingRoot[]>> {
		const outcome = await this.call((client) =>
			client.getDocTree.query({ path: dirPath, maxDepth }),
		);
		return outcome.kind === "ok" ? { kind: "ok", value: outcome.value.roots } : outcome;
	}

	listRoots(): Promise<RemoteOutcome<ListRootsOutput>> {
		return this.call((client) => client.listRoots.query());
	}

	addRoots(dirs: string[]): Promise<RemoteOutcome<AddRootsOutput>> {
		return this.call((client) => client.addRoots.mutate({ dirs }));
	}

	removeRoots(dirs: string[]): Promise<RemoteOutcome<RemoveRootsOutput>> {
		return this.call((client) => client.removeRoots.mutate({ dirs }));
	}

	serverInfo(): Promise<RemoteOutcome<ServerInfoOutput>> {
		return this.call((client) => client.getServerInfo.query());
	}

	createPairing(label: string | undefined): Promise<RemoteOutcome<CreatePairingOutput>> {
		return this.call((client) => client.createPairing.mutate({ label }));
	}

	pairingStatus(sessionId: string): Promise<RemoteOutcome<PairingStatusOutput>> {
		return this.call((client) => client.getPairingStatus.query({ sessionId }));
	}

	listSessions(): Promise<RemoteOutcome<ListSessionsOutput>> {
		return this.call((client) => client.listSessions.query());
	}

	revokeSessions(target: Inputs["revokeSessions"]): Promise<RemoteOutcome<{ ended: string[] }>> {
		return this.call((client) => client.revokeSessions.mutate(target));
	}

	rotateSigningKey(): Promise<RemoteOutcome<{ keyId: string }>> {
		return this.call((client) => client.rotateSigningKey.mutate());
	}

	openDocument(input: OpenDocumentInput): Promise<RemoteOutcome<OpenDocumentOutput>> {
		return this.call((client) => client.openDocument.mutate(input));
	}
}
