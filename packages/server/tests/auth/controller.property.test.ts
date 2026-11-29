import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { assert, asyncProperty, constantFrom, option, stringMatching } from "fast-check";
import { createCallerFactory, type SessionCookies } from "../../src/api/trpc.js";
import { appRouter } from "../../src/api/router.js";
import { fixtureRegistry as registry } from "../fixtures/registry.js";
import { makeContext } from "../helpers/context.js";
import { pairDevice, testAuth } from "../helpers/auth.js";

let dir: string;
beforeAll(async () => {
	dir = await fs.realpath(
		await fs.mkdtemp(path.join(os.tmpdir(), "mdxserve-auth-controller-property-")),
	);
});
afterAll(() => fs.rm(dir, { recursive: true, force: true }));

const createCaller = createCallerFactory(appRouter);
const noCookies: SessionCookies = { refreshToken: () => undefined, set: () => {}, clear: () => {} };

it("never returns tokens in the body to a caller that asked for cookies, whatever it sends", async () => {
	await assert(
		asyncProperty(
			constantFrom("fresh", "used", "garbage"),
			option(stringMatching(/^[A-Za-z0-9 ]{1,20}$/), { nil: undefined }),
			async (which, deviceName) => {
				const { auth } = testAuth();
				const pairing = await auth.createPairing();
				if (pairing.kind !== "ok") throw new Error();
				if (which === "used") await auth.redeem({ ...pairing, transport: "body" });
				const input =
					which === "garbage"
						? { authToken: "a".repeat(120), refreshToken: "b".repeat(120) }
						: pairing;
				const api = createCaller(
					makeContext(dir, registry, {
						auth,
						caller: { kind: "anonymous", reason: "missing" },
						cookies: noCookies,
					}),
				);
				try {
					const answer = await api.redeemPairing({
						authToken: input.authToken,
						refreshToken: input.refreshToken,
						deviceName,
						respondWith: "cookie",
					});
					expect(answer.tokens).toBeNull();
					expect(JSON.stringify(answer)).not.toMatch(/eyJ/);
				} catch (error) {
					expect(JSON.stringify(error)).not.toMatch(/eyJ/);
				}
			},
		),
		{ numRuns: 40 },
	);
});

it("never returns tokens in the body when the refresh token came from the cookie", async () => {
	await assert(
		asyncProperty(constantFrom("valid", "ended", "garbage"), async (which) => {
			const { auth } = testAuth();
			const { redeemed } = await pairDevice(auth);
			if (which === "ended") auth.revoke("all");
			const refreshToken = which === "garbage" ? "c".repeat(150) : redeemed.refreshToken;
			const cookies: SessionCookies = { ...noCookies, refreshToken: () => refreshToken };
			const api = createCaller(
				makeContext(dir, registry, {
					auth,
					caller: { kind: "anonymous", reason: "expired" },
					cookies,
				}),
			);
			try {
				const answer = await api.refreshSession({});
				expect(answer.tokens).toBeNull();
			} catch (error) {
				expect(JSON.stringify(error)).not.toMatch(/eyJ/);
			}
		}),
		{ numRuns: 30 },
	);
});
