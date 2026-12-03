import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type http from "node:http";
import { afterAll, beforeAll, expect, it } from "vitest";
import { RemoteClient } from "../../src/servers/remote.js";
import { CliCredentials, localCliCredentials } from "../../src/servers/cli-credentials.js";
import type { ServerRecord } from "../../src/servers/server-registry.js";
import { cliCredentialFile } from "../../src/auth/adapters/cli-credential.js";
import { makeRequestContext, startTestServer } from "../helpers/http.js";
import { fixtureRegistry as registry } from "../fixtures/registry.js";
import { TEST_CLI_CREDENTIAL, testAuth, testClock } from "../helpers/auth.js";
import { testServerInfo } from "../helpers/server-info.js";

let dir: string;
let home: string;
let previousHome: string | undefined;
let server: http.Server;
let port: number;
const service = testAuth({ clock: testClock(Math.floor(Date.now() / 1000)) });

beforeAll(async () => {
	dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "mdxserve-remote-auth-")));
	home = path.join(dir, "home");
	await fs.mkdir(path.join(dir, "docs"));
	await fs.writeFile(path.join(dir, "docs", "alpha.md"), "# Alpha\n\nAbout gizmos.\n");
	const started = await startTestServer(
		makeRequestContext(path.join(dir, "docs"), registry, {
			auth: service.auth,
			serverInfo: testServerInfo({ auth: "code" }),
		}),
	);
	server = started.server;
	port = Number(new URL(started.base).port);
	previousHome = process.env.MDXSERVE_HOME;
	process.env.MDXSERVE_HOME = home;
});

afterAll(async () => {
	server.close();
	if (previousHome === undefined) delete process.env.MDXSERVE_HOME;
	else process.env.MDXSERVE_HOME = previousHome;
	await fs.rm(dir, { recursive: true, force: true });
});

const record = (): ServerRecord => ({
	pid: process.pid,
	host: "127.0.0.1",
	port,
	roots: [path.join(dir, "docs")],
	startedAt: Date.now(),
});

it("presents the CLI credential the server wrote to MDXSERVE_HOME, never touching a key store", async () => {
	// What an agent over SSH or in a sandbox has: the user's files, no keychain.
	expect(cliCredentialFile(home).write(TEST_CLI_CREDENTIAL)).toEqual({ kind: "ok" });
	const remote = new RemoteClient(record, { credentials: localCliCredentials() });
	expect((await remote.listRoots()).kind).toBe("ok");
	expect((await remote.searchDocs("gizmos")).kind).toBe("ok");
	expect((await remote.validateDoc(path.join(dir, "docs", "alpha.md"))).kind).toBe("ok");
	const created = await remote.createPairing(undefined);
	expect(created.kind).toBe("ok");
	if (created.kind === "ok") expect(created.value.code).toMatch(/^[A-Za-z0-9_-]{22}$/);
});

it("is unavailable, with one line on stderr, when there is no credential to read", async () => {
	const lines: string[] = [];
	const remote = new RemoteClient(record, {
		credentials: new CliCredentials(async () => undefined),
		warn: (line) => lines.push(line),
	});
	expect(await remote.validateDoc(path.join(dir, "docs", "alpha.md"))).toEqual({
		kind: "unavailable",
	});
	expect(await remote.listRoots()).toEqual({ kind: "unavailable" });
	expect(lines).toEqual([
		"mdxserve: could not read the CLI credential, so the running server was not asked",
	]);
});

it("reports the server's refusal of a credential that is not the one it wrote", async () => {
	const remote = new RemoteClient(record, {
		credentials: new CliCredentials(async () => "x".repeat(43)),
	});
	expect(await remote.listRoots()).toEqual({
		kind: "error",
		message: "This server requires pairing. On its computer run: mdxserve devices pair",
	});
});

it("refuses a credential file that other users can read", async () => {
	const file = cliCredentialFile(home);
	file.write(TEST_CLI_CREDENTIAL);
	if (process.platform === "win32") return;
	await fs.chmod(file.path, 0o644);
	const read = file.read();
	expect(read.kind).toBe("unavailable");
	expect(JSON.stringify(read)).not.toContain(TEST_CLI_CREDENTIAL);
	await fs.chmod(file.path, 0o600);
	expect(file.read()).toEqual({ kind: "ok", secret: TEST_CLI_CREDENTIAL });
});
