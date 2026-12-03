import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { TRPCError } from "@trpc/server";
import { afterAll, beforeAll, expect, it } from "vitest";
import { assert, asyncProperty, constantFrom, oneof, string } from "fast-check";
import { createCallerFactory, type ProcedureAccess } from "../../src/api/trpc.js";
import { appRouter } from "../../src/api/router.js";
import type { Caller } from "../../src/auth/service.js";
import { sign, generateSigningKey } from "../../src/auth/jwt.js";
import { fixtureRegistry as registry } from "../fixtures/registry.js";
import { makeContext } from "../helpers/context.js";
import { pairDevice, TEST_CLI_CREDENTIAL, testAuth } from "../helpers/auth.js";

let dir: string;
beforeAll(async () => {
	dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "mdxserve-access-")));
	await fs.writeFile(path.join(dir, "secret.md"), "# Secret\n");
});
afterAll(() => fs.rm(dir, { recursive: true, force: true }));

const procedures = appRouter._def.procedures as Record<
	string,
	{ _def: { meta?: { access?: ProcedureAccess; openBecause?: string } } }
>;
const names = Object.keys(procedures);
const accessOf = (name: string) => procedures[name]._def.meta?.access;
const gated = names.filter((name) => accessOf(name) !== "open");
const createCaller = createCallerFactory(appRouter);

async function codeOf(run: () => Promise<unknown>): Promise<string | undefined> {
	try {
		await run();
		return undefined;
	} catch (error) {
		return error instanceof TRPCError ? error.code : "not a TRPCError";
	}
}

function call(caller: Caller, name: string, auth = testAuth().auth) {
	const api = createCaller(
		makeContext(dir, registry, { auth, caller, isLoopback: true }),
	) as unknown as Record<string, (input: unknown) => Promise<unknown>>;
	return codeOf(() => api[name]({ path: path.join(dir, "secret.md") }));
}

it("opens exactly getServerInfo, redeemPairing and refreshSession, each saying why", () => {
	const open = names.filter((name) => accessOf(name) === "open").sort();
	expect(open).toEqual(["getServerInfo", "redeemPairing", "refreshSession"]);
	for (const name of open)
		expect(procedures[name]._def.meta?.openBecause?.length).toBeGreaterThan(20);
	for (const name of names) expect(["open", "paired-device", "cli"]).toContain(accessOf(name));
	expect(names.filter((name) => accessOf(name) === "cli").sort()).toEqual([
		"createPairing",
		"getPairingStatus",
		"listSessions",
		"openDocument",
		"revokeSessions",
		"rotateSigningKey",
	]);
});

it("refuses every other procedure to an anonymous caller with UNAUTHORIZED, before reading its input (L1)", async () => {
	for (const reason of ["missing", "invalid", "expired", "ended"] as const) {
		for (const name of gated)
			expect(await call({ kind: "anonymous", reason }, name), name).toBe("UNAUTHORIZED");
	}
});

it("lets a paired device through to the paired-device procedures, but not the CLI ones", async () => {
	const { auth } = testAuth();
	const { redeemed } = await pairDevice(auth);
	const pairedDevice = await auth.authenticate(
		{ token: redeemed.authToken, via: "cookie" },
		{ sameMachine: true },
	);
	for (const name of gated) {
		const code = await call(pairedDevice, name, auth);
		if (accessOf(name) === "cli") expect(code, name).toBe("FORBIDDEN");
		else expect(code, name).not.toBe("UNAUTHORIZED");
	}
});

it("no token that this service did not issue for an active paired device reaches a gated procedure", async () => {
	const { auth, key, clock } = testAuth();
	const { pairing, redeemed } = await pairDevice(auth);
	const other = generateSigningKey();
	const expired = await sign(key, {
		use: "a",
		sid: redeemed.pairedDeviceId,
		iat: clock.now() - 7200,
		exp: clock.now() - 3600,
	});
	const tokens = oneof(
		string({ maxLength: 400 }),
		constantFrom(
			pairing.code,
			redeemed.refreshToken,
			expired,
			await sign(other, {
				use: "a",
				sid: redeemed.pairedDeviceId,
				iat: clock.now(),
				exp: clock.now() + 60,
			}),
			await sign(key, {
				use: "a",
				sid: "AAAAAAAAAAAAAAAA",
				iat: clock.now(),
				exp: clock.now() + 60,
			}),
			redeemed.authToken.slice(0, -3) + "AAA",
		),
	);
	await assert(
		asyncProperty(
			tokens,
			constantFrom(...gated),
			constantFrom("cookie" as const, "header" as const),
			async (token, name, via) => {
				const caller = await auth.authenticate({ token, via }, { sameMachine: false });
				expect(caller.kind).toBe("anonymous");
				expect(await call(caller, name, auth)).toBe("UNAUTHORIZED");
				// The CLI credential, or anything in its place, counts only on a same-machine connection.
				for (const cliCredential of [TEST_CLI_CREDENTIAL, token]) {
					const fromAfar = await auth.authenticate({ cliCredential }, { sameMachine: false });
					expect(await call(fromAfar, name, auth)).toBe("UNAUTHORIZED");
				}
			},
		),
		{ numRuns: 300 },
	);
});
