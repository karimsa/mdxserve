import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type http from "node:http";
import { afterAll, beforeAll, expect, it } from "vitest";
import { RemoteClient } from "../../src/servers/remote.js";
import { CliCredentials } from "../../src/servers/cli-credentials.js";
import type { ServerRecord } from "../../src/servers/server-registry.js";
import { generateSigningKey, verify } from "../../src/auth/jwt.js";
import { makeRequestContext, startTestServer } from "../helpers/http.js";
import { fixtureRegistry as registry } from "../fixtures/registry.js";
import { testAuth, testClock } from "../helpers/auth.js";
import { testServerInfo } from "../helpers/server-info.js";

let dir: string;
let server: http.Server;
let port: number;
// The real clock: the CLI signs its tokens with it, and a token issued after the service's
// clock is refused as issued in the future.
const service = testAuth({
	clock: { now: () => Math.floor(Date.now() / 1000), advance: () => {} },
});

beforeAll(async () => {
	dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "mdxserve-remote-auth-")));
	await fs.writeFile(path.join(dir, "alpha.md"), "# Alpha\n\nAbout gizmos.\n");
	const started = await startTestServer(
		makeRequestContext(dir, registry, {
			auth: service.auth,
			serverInfo: testServerInfo({ auth: "jwt" }),
		}),
	);
	server = started.server;
	port = Number(new URL(started.base).port);
});

afterAll(async () => {
	server.close();
	await fs.rm(dir, { recursive: true, force: true });
});

const record = (): ServerRecord => ({
	pid: process.pid,
	host: "127.0.0.1",
	port,
	roots: [dir],
	startedAt: Date.now(),
});

it("signs its calls with a CLI token from the signing key", async () => {
	const remote = new RemoteClient(record, {
		credentials: new CliCredentials(async () => [service.key]),
	});
	const outcome = await remote.listRoots();
	expect(outcome).toEqual({ kind: "ok", value: { roots: [{ name: path.basename(dir), dir }] } });
	expect((await remote.searchDocs("gizmos")).kind).toBe("ok");
	const created = await remote.createPairing("From the CLI");
	expect(created.kind).toBe("ok");
});

it("starts a pairing without a label, as `mdxserve pair` with no --name does", async () => {
	const remote = new RemoteClient(record, {
		credentials: new CliCredentials(async () => [service.key]),
	});
	const created = await remote.createPairing(undefined);
	expect(created.kind).toBe("ok");
});

it("tries the other key once when the first is refused", async () => {
	const remote = new RemoteClient(record, {
		credentials: new CliCredentials(async () => [generateSigningKey(), service.key]),
	});
	expect((await remote.listRoots()).kind).toBe("ok");
});

it("is unavailable, with one line on stderr, when no key can be read", async () => {
	const lines: string[] = [];
	const remote = new RemoteClient(record, {
		credentials: new CliCredentials(async () => []),
		warn: (line) => lines.push(line),
	});
	expect(await remote.validateDoc(path.join(dir, "alpha.md"))).toEqual({ kind: "unavailable" });
	expect(await remote.listRoots()).toEqual({ kind: "unavailable" });
	expect(lines).toEqual([
		"mdxserve: could not read the signing key, so the running server was not asked",
	]);
});

it("reports the server's refusal when every key is refused", async () => {
	const remote = new RemoteClient(record, {
		credentials: new CliCredentials(async () => [generateSigningKey()]),
	});
	const outcome = await remote.listRoots();
	expect(outcome).toEqual({
		kind: "error",
		message: "This server requires pairing. On its computer run: mdxserve pair",
	});
});

it("signs again when the token has under 10 seconds left", async () => {
	const clock = testClock();
	const key = generateSigningKey();
	const credentials = new CliCredentials(async () => [key], clock.now);
	const first = await credentials.token(0);
	clock.advance(49);
	expect(await credentials.token(0)).toBe(first);
	clock.advance(2);
	const second = await credentials.token(0);
	expect(second).not.toBe(first);
	expect((await verify(key, second ?? "", clock.now())).kind).toBe("ok");
	expect(await credentials.token(1)).toBeUndefined();
});
