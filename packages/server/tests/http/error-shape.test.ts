import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type http from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getPackageRoot } from "../../src/infra/pkg.js";
import { fixtureRegistry as registry } from "../fixtures/registry.js";
import { makeRequestContext, startTestServer } from "../helpers/http.js";
import { testAuth } from "../helpers/auth.js";
import { testServerInfo } from "../helpers/server-info.js";

let dir: string;
const servers: http.Server[] = [];
let openBase: string;
let codeBase: string;

beforeAll(async () => {
	dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "mdxserve-error-shape-")));
	const open = await startTestServer(makeRequestContext(dir, registry));
	const locked = await startTestServer(
		makeRequestContext(dir, registry, {
			auth: testAuth().auth,
			serverInfo: testServerInfo({ auth: "code" }),
		}),
	);
	servers.push(open.server, locked.server);
	openBase = open.base;
	codeBase = locked.base;
});

afterAll(async () => {
	for (const server of servers) server.close();
	await fs.rm(dir, { recursive: true, force: true });
});

/** The body of a failed tRPC request, checked for anything that names this machine's files. */
async function errorBody(
	url: string,
): Promise<{ status: number; body: string; error: Record<string, unknown> }> {
	const response = await fetch(url);
	const body = await response.text();
	return { status: response.status, body, error: JSON.parse(body).error };
}

function expectNothingLocal(body: string) {
	expect(body).not.toContain('"stack"');
	expect(body).not.toContain("file://");
	expect(body).not.toContain("node_modules");
	expect(body).not.toContain(getPackageRoot());
	expect(body).not.toContain(os.homedir());
	expect(body).not.toMatch(/\bat \S+ \(/);
}

const input = (value: unknown) => `?input=${encodeURIComponent(JSON.stringify(value))}`;

describe("tRPC error responses", () => {
	it("carry no stack trace or file path for a procedure's own error, and keep its message and code", async () => {
		const { status, body, error } = await errorBody(
			`${openBase}/__mdxserve/trpc/getComponent${input({ name: "NoSuchThing" })}`,
		);
		expect(status).toBe(404);
		expect((error.data as { code: string }).code).toBe("NOT_FOUND");
		expect(typeof error.message).toBe("string");
		expectNothingLocal(body);
	});

	it("carry none for an input validation error", async () => {
		const { status, body, error } = await errorBody(
			`${openBase}/__mdxserve/trpc/getComponent${input({ name: 42 })}`,
		);
		expect(status).toBe(400);
		expect((error.data as { code: string }).code).toBe("BAD_REQUEST");
		expectNothingLocal(body);
	});

	it("carry none for the 401 an unpaired caller gets in auth mode code", async () => {
		const { status, body, error } = await errorBody(
			`${codeBase}/__mdxserve/trpc/getDocTree${input({})}`,
		);
		expect(status).toBe(401);
		expect(error.message).toBe(
			"This server requires pairing. On its computer run: mdxserve devices pair",
		);
		expectNothingLocal(body);
	});
});
