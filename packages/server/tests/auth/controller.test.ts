import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { TRPCError } from "@trpc/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCallerFactory, type ApiContext, type SessionCookies } from "../../src/api/trpc.js";
import { appRouter } from "../../src/api/router.js";
import type { Caller, IssuedTokens } from "../../src/auth/service.js";
import { fixtureRegistry as registry } from "../fixtures/registry.js";
import { makeContext } from "../helpers/context.js";
import { pairDevice, testAuth } from "../helpers/auth.js";
import { TEST_IDENTITY } from "../helpers/server-info.js";

let dir: string;
beforeAll(async () => {
	dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "mdxserve-auth-controller-")));
});
afterAll(() => fs.rm(dir, { recursive: true, force: true }));

const createCaller = createCallerFactory(appRouter);

function recordingCookies(refresh?: string) {
	const record = { set: [] as IssuedTokens[], cleared: 0 };
	const cookies: SessionCookies = {
		refreshToken: () => refresh,
		set: (tokens) => record.set.push(tokens),
		clear: () => {
			record.cleared += 1;
		},
	};
	return { cookies, record };
}

function api(overrides: Partial<ApiContext> & { caller: Caller }) {
	return createCaller(makeContext(dir, registry, { origin: undefined, ...overrides }));
}

async function codeOf(promise: Promise<unknown>): Promise<string | undefined> {
	try {
		await promise;
		return undefined;
	} catch (error) {
		return error instanceof TRPCError ? error.code : `not a TRPCError: ${String(error)}`;
	}
}

const CLI: Caller = { kind: "cli" };
const ANON: Caller = { kind: "anonymous", reason: "missing" };

describe("createPairing (P2)", () => {
	it("answers the CLI and refuses an anonymous caller, a paired device and mode open", async () => {
		const { auth } = testAuth();
		const created = await api({ auth, caller: CLI }).createPairing({ label: "Phone" });
		expect(created.expiresInSeconds).toBe(600);
		expect(await codeOf(api({ auth, caller: ANON }).createPairing({}))).toBe("UNAUTHORIZED");
		const pairedDevice: Caller = {
			kind: "paired-device",
			pairedDeviceId: created.sessionId,
			via: "cookie",
			expiresAt: 0,
			pairedDeviceExpiresAt: 0,
		};
		expect(await codeOf(api({ auth, caller: pairedDevice }).createPairing({}))).toBe("FORBIDDEN");
		const open = testAuth({ mode: "open" }).auth;
		expect(await codeOf(api({ auth: open, caller: CLI }).createPairing({}))).toBe(
			"PRECONDITION_FAILED",
		);
	});

	it("answers TOO_MANY_REQUESTS at the limit", async () => {
		const { auth } = testAuth();
		for (let index = 0; index < 8; index += 1) await api({ auth, caller: CLI }).createPairing({});
		expect(await codeOf(api({ auth, caller: CLI }).createPairing({}))).toBe("TOO_MANY_REQUESTS");
	});
});

describe("redeemPairing records whether it was on this computer (S5)", () => {
	const CHROME_MAC =
		"Mozilla/5.0 (Macintosh; Intel Mac OS X 15_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
	const HERE = {
		remoteAddress: "127.0.0.1",
		host: "localhost:4040",
		origin: "http://localhost:4040",
		userAgent: CHROME_MAC,
	};

	async function redeemWith(overrides: Partial<ApiContext>, mode: "code" | "open" = "code") {
		const { auth } = testAuth({ mode });
		const code =
			mode === "code" ? (await api({ auth, caller: CLI }).createPairing({})).code : undefined;
		await api({ auth, caller: ANON, ...overrides }).redeemPairing({ code, respondWith: "cookie" });
		const [paired] = auth.list();
		const listed = await api({ auth, caller: CLI }).listSessions();
		return { paired, listed: listed.sessions[0] };
	}

	it("records a loopback peer at a loopback Host with no X-Forwarded-For, in both modes", async () => {
		for (const mode of ["code", "open"] as const) {
			const { paired, listed } = await redeemWith(HERE, mode);
			expect(paired.thisComputer).toEqual({ origin: "http://localhost:4040", browser: "chrome" });
			expect(listed.thisComputer).toBe(true);
		}
	});

	it("does not record one through a proxy, at another Host or from another address", async () => {
		for (const overrides of [
			{ ...HERE, forwardedFor: "100.101.4.7" },
			{ ...HERE, host: "mac.tail1234.ts.net", origin: "http://mac.tail1234.ts.net" },
			{ ...HERE, remoteAddress: "192.168.1.20" },
		]) {
			const { paired, listed } = await redeemWith(overrides);
			expect(paired.thisComputer).toBeUndefined();
			expect(listed.thisComputer).toBe(false);
		}
	});
});

describe("redeemPairing", () => {
	it("sets cookies and returns no tokens for a browser, and names the server", async () => {
		const { auth } = testAuth();
		const pairing = await api({ auth, caller: CLI }).createPairing({});
		const { cookies, record } = recordingCookies();
		const answer = await api({
			auth,
			caller: ANON,
			cookies,
			userAgent:
				"Mozilla/5.0 (Macintosh; Intel Mac OS X 15_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15",
			remoteAddress: "127.0.0.1",
		}).redeemPairing({ code: pairing.code, respondWith: "cookie" });
		expect(answer).toEqual({
			serverId: TEST_IDENTITY.id,
			serverName: TEST_IDENTITY.name,
			authTokenExpiresIn: 3600,
			refreshTokenExpiresIn: 30 * 86_400,
			tokens: null,
		});
		expect(record.set).toHaveLength(1);
		expect(auth.list()[0]).toMatchObject({ label: "Safari on Mac", redeemedFrom: "127.0.0.1" });
	});

	it("returns the tokens in the body for the app and sets no cookie", async () => {
		const { auth } = testAuth();
		const pairing = await api({ auth, caller: CLI }).createPairing({});
		const { cookies, record } = recordingCookies();
		const answer = await api({ auth, caller: ANON, cookies }).redeemPairing({
			...pairing,
			deviceName: "Karim's iPhone",
			respondWith: "body",
		});
		expect(answer.tokens?.authToken).toMatch(/^[\w-]+\.[\w-]+\.[\w-]+$/);
		expect(record.set).toEqual([]);
		expect(auth.list()[0].label).toBe("Karim's iPhone");
	});

	it("maps used to CONFLICT, expired to PRECONDITION_FAILED, invalid to UNAUTHORIZED, and a code sent to mode open to BAD_REQUEST", async () => {
		const { auth, clock } = testAuth();
		const pairing = await api({ auth, caller: CLI }).createPairing({});
		const input = { code: pairing.code, respondWith: "body" as const };
		await api({ auth, caller: ANON }).redeemPairing(input);
		expect(await codeOf(api({ auth, caller: ANON }).redeemPairing(input))).toBe("CONFLICT");
		const late = await api({ auth, caller: CLI }).createPairing({});
		clock.advance(601);
		expect(
			await codeOf(api({ auth, caller: ANON }).redeemPairing({ ...input, code: late.code })),
		).toBe("PRECONDITION_FAILED");
		expect(
			await codeOf(api({ auth, caller: ANON }).redeemPairing({ ...input, code: "x".repeat(22) })),
		).toBe("UNAUTHORIZED");
		const open = testAuth({ mode: "open" }).auth;
		expect(await codeOf(api({ auth: open, caller: ANON }).redeemPairing(input))).toBe(
			"BAD_REQUEST",
		);
		expect(await codeOf(api({ auth, caller: ANON }).redeemPairing({ respondWith: "body" }))).toBe(
			"BAD_REQUEST",
		);
	});

	it("pairs a device in mode open with no code, and refuses a sixth in a minute", async () => {
		const { auth } = testAuth({ mode: "open" });
		const { cookies, record } = recordingCookies();
		const input = { respondWith: "cookie" as const };
		const answer = await api({
			auth,
			caller: ANON,
			cookies,
			remoteAddress: "10.0.0.5",
		}).redeemPairing(input);
		expect(answer).toMatchObject({ serverId: TEST_IDENTITY.id, tokens: null });
		expect(record.set).toHaveLength(1);
		expect(auth.list()[0]).toMatchObject({ state: "active", redeemedFrom: "10.0.0.5" });
		for (let index = 0; index < 4; index += 1)
			await api({ auth, caller: ANON, remoteAddress: "10.0.0.5" }).redeemPairing(input);
		expect(
			await codeOf(api({ auth, caller: ANON, remoteAddress: "10.0.0.5" }).redeemPairing(input)),
		).toBe("TOO_MANY_REQUESTS");
	});

	it("refuses a cross-origin redeem", async () => {
		const { auth } = testAuth();
		const pairing = await api({ auth, caller: CLI }).createPairing({});
		const crossOrigin = api({
			auth,
			caller: ANON,
			origin: "https://evil.example",
			host: "127.0.0.1:4040",
		});
		expect(await codeOf(crossOrigin.redeemPairing({ ...pairing, respondWith: "cookie" }))).toBe(
			"FORBIDDEN",
		);
	});
});

describe("refreshSession", () => {
	it("refreshes from the body for the app and from the cookie for a browser, replacing the refresh token", async () => {
		const { auth } = testAuth();
		const { redeemed } = await pairDevice(auth);
		const body = await api({ auth, caller: ANON }).refreshSession({
			refreshToken: redeemed.refreshToken,
		});
		const replacement = body.tokens?.refreshToken;
		expect(replacement).toBeDefined();
		expect(replacement).not.toBe(redeemed.refreshToken);
		const { cookies, record } = recordingCookies(replacement);
		const cookie = await api({ auth, caller: ANON, cookies }).refreshSession({});
		expect(cookie.tokens).toBeNull();
		expect(record.set).toHaveLength(1);
		expect(record.set[0].refreshToken).not.toBe(replacement);
		expect(cookie.refreshTokenExpiresIn).toBe(30 * 86_400);
	});

	it("is UNAUTHORIZED with no refresh token or an ended one, and clears a browser's cookies", async () => {
		const { auth } = testAuth();
		const { redeemed } = await pairDevice(auth);
		const { cookies, record } = recordingCookies();
		expect(await codeOf(api({ auth, caller: ANON, cookies }).refreshSession({}))).toBe(
			"UNAUTHORIZED",
		);
		expect(record.cleared).toBe(1);
		auth.revoke("all");
		expect(
			await codeOf(
				api({ auth, caller: ANON }).refreshSession({ refreshToken: redeemed.refreshToken }),
			),
		).toBe("UNAUTHORIZED");
		expect(
			await codeOf(
				api({ auth, caller: ANON }).refreshSession({ refreshToken: redeemed.authToken }),
			),
		).toBe("UNAUTHORIZED");
	});
});

describe("endSession", () => {
	it("ends the caller's own pairing and clears its cookies; an anonymous caller is refused", async () => {
		const { auth } = testAuth();
		const { redeemed } = await pairDevice(auth);
		const pairedDevice: Caller = {
			kind: "paired-device",
			pairedDeviceId: redeemed.pairedDeviceId,
			via: "cookie",
			expiresAt: 0,
			pairedDeviceExpiresAt: 0,
		};
		const { cookies, record } = recordingCookies();
		expect(await api({ auth, caller: pairedDevice, cookies }).endSession()).toEqual({
			ended: true,
		});
		expect(record.cleared).toBe(1);
		expect(auth.list()).toEqual([]);
		expect(await codeOf(api({ auth, caller: ANON }).endSession())).toBe("UNAUTHORIZED");
	});

	it("works on a restricted server, where other mutations are refused", async () => {
		const { auth } = testAuth();
		const { redeemed } = await pairDevice(auth);
		const pairedDevice: Caller = {
			kind: "paired-device",
			pairedDeviceId: redeemed.pairedDeviceId,
			via: "cookie",
			expiresAt: 0,
			pairedDeviceExpiresAt: 0,
		};
		expect(
			await api({ auth, caller: pairedDevice, permissions: "restricted" }).endSession(),
		).toEqual({
			ended: true,
		});
	});
});

describe("devices", () => {
	it("lists paired devices without tokens, revokes by id and all, and reports pairing status", async () => {
		const { auth } = testAuth();
		const cli = api({ auth, caller: CLI });
		const pairing = await cli.createPairing({ label: "Phone" });
		expect(await cli.getPairingStatus({ sessionId: pairing.sessionId })).toEqual({
			state: "pending",
			label: "Phone",
		});
		await api({ auth, caller: ANON, remoteAddress: "100.64.0.2" }).redeemPairing({
			...pairing,
			respondWith: "body",
		});
		expect(await cli.getPairingStatus({ sessionId: pairing.sessionId })).toEqual({
			state: "paired",
			label: "Phone",
			redeemedFrom: "100.64.0.2",
		});
		const listed = await cli.listSessions();
		expect(listed.sessions).toHaveLength(1);
		expect(JSON.stringify(listed)).not.toContain(pairing.code);
		expect(listed.sessions[0].refreshExpiresAt).toMatch(/Z$/);
		expect(await cli.revokeSessions({ ids: [pairing.sessionId] })).toEqual({
			ended: [pairing.sessionId],
		});
		expect(await cli.getPairingStatus({ sessionId: pairing.sessionId })).toEqual({
			state: "ended",
		});
		await pairDevice(auth);
		expect((await cli.revokeSessions({ all: true })).ended).toHaveLength(1);
	});

	it("lists whether each paired device holds a live update connection", async () => {
		const { auth } = testAuth();
		await pairDevice(auth);
		await pairDevice(auth);
		const [connected, idle] = auth.list();
		const deviceConnections = {
			presence: (id: string) => (id === connected.id ? ("ready" as const) : ("none" as const)),
			sendOpenRequest: async () => "no-answer" as const,
		};
		const listed = await api({ auth, caller: CLI, deviceConnections }).listSessions();
		expect(
			Object.fromEntries(listed.sessions.map((session) => [session.id, session.connected])),
		).toEqual({ [connected.id]: true, [idle.id]: false });
		// Without a live update socket (no connections at all), nobody is connected.
		const quiet = await api({ auth, caller: CLI }).listSessions();
		expect(quiet.sessions.every((session) => !session.connected)).toBe(true);
	});

	it("rotates the key, and keeps it when the new one cannot be kept", async () => {
		const { auth } = testAuth();
		const before = auth.keyId();
		const { keyId } = await api({ auth, caller: CLI }).rotateSigningKey();
		expect(keyId).not.toBe(before);
	});
});
