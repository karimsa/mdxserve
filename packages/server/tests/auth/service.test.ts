import { describe, expect, it, vi } from "vitest";
import { generateSigningKey, sign, verify, mintCliToken } from "../../src/auth/jwt.js";
import { AuthService } from "../../src/auth/service.js";
import { memorySessionStore, pairDevice, testAuth, testClock } from "../helpers/auth.js";

async function claimsOf(token: string, key: Parameters<typeof verify>[0], now: number) {
	const verified = await verify(key, token, now);
	if (verified.kind !== "ok") throw new Error(`token ${verified.kind}`);
	return verified.claims;
}

describe("pairing", () => {
	it("issues a pair of gen 0 tokens that expire 1 hour and 24 hours after issue (P3, P4)", async () => {
		const { auth, key, clock } = testAuth();
		const pairing = await auth.createPairing("Phone");
		if (pairing.kind !== "ok") throw new Error();
		const authClaims = await claimsOf(pairing.authToken, key, clock.now());
		const refreshClaims = await claimsOf(pairing.refreshToken, key, clock.now());
		expect(authClaims).toMatchObject({ use: "a", gen: 0, sid: pairing.sessionId });
		expect(authClaims.exp - authClaims.iat).toBe(3600);
		expect(refreshClaims).toMatchObject({ use: "r", gen: 0, sid: pairing.sessionId });
		expect(refreshClaims.exp - refreshClaims.iat).toBe(86_400);
		expect(pairing.expiresInSeconds).toBe(600);
		expect(auth.pairingStatus(pairing.sessionId)).toEqual({ state: "pending", label: "Phone" });
	});

	it("redeems once: the second redeem of the same link is used (P10)", async () => {
		const { auth, key, clock } = testAuth();
		const { pairing, redeemed } = await pairDevice(auth);
		expect(redeemed.authTokenExpiresIn).toBe(3600);
		expect(redeemed.refreshTokenExpiresIn).toBe(86_400);
		expect(await claimsOf(redeemed.authToken, key, clock.now())).toMatchObject({
			use: "a",
			gen: 1,
		});
		const again = await auth.redeem({
			authToken: pairing.authToken,
			refreshToken: pairing.refreshToken,
			transport: "body",
		});
		expect(again.kind).toBe("used");
		expect(auth.pairingStatus(pairing.sessionId)).toEqual({
			state: "paired",
			label: "Test device",
			redeemedFrom: "100.64.0.9",
		});
	});

	it("refuses a link 10 minutes after it was issued (P11), and reports it expired", async () => {
		const { auth, clock } = testAuth();
		const pairing = await auth.createPairing();
		if (pairing.kind !== "ok") throw new Error();
		clock.advance(600);
		const result = await auth.redeem({
			authToken: pairing.authToken,
			refreshToken: pairing.refreshToken,
			transport: "cookie",
		});
		expect(result.kind).toBe("expired");
		expect(auth.pairingStatus(pairing.sessionId)).toEqual({ state: "expired" });
	});

	it("redeems a link one second before its window ends", async () => {
		const { auth, clock } = testAuth();
		const pairing = await auth.createPairing();
		if (pairing.kind !== "ok") throw new Error();
		clock.advance(599);
		expect(
			(
				await auth.redeem({
					authToken: pairing.authToken,
					refreshToken: pairing.refreshToken,
					transport: "cookie",
				})
			).kind,
		).toBe("ok");
	});

	it("refuses two tokens of different pairings, tokens of another key and swapped tokens", async () => {
		const { auth } = testAuth();
		const first = await auth.createPairing();
		const second = await auth.createPairing();
		if (first.kind !== "ok" || second.kind !== "ok") throw new Error();
		expect(
			(
				await auth.redeem({
					authToken: first.authToken,
					refreshToken: second.refreshToken,
					transport: "body",
				})
			).kind,
		).toBe("invalid");
		expect(
			(
				await auth.redeem({
					authToken: first.refreshToken,
					refreshToken: first.authToken,
					transport: "body",
				})
			).kind,
		).toBe("invalid");
		const foreign = await testAuth().auth.createPairing();
		if (foreign.kind !== "ok") throw new Error();
		expect(
			(
				await auth.redeem({
					authToken: foreign.authToken,
					refreshToken: foreign.refreshToken,
					transport: "body",
				})
			).kind,
		).toBe("invalid");
		// Both still redeem afterwards: a failed attempt spends nothing.
		expect(
			(
				await auth.redeem({
					authToken: first.authToken,
					refreshToken: first.refreshToken,
					transport: "body",
				})
			).kind,
		).toBe("ok");
	});

	it("refuses a session's own gen 1 tokens as a pairing", async () => {
		const { auth } = testAuth();
		const { redeemed } = await pairDevice(auth);
		expect(
			(
				await auth.redeem({
					authToken: redeemed.authToken,
					refreshToken: redeemed.refreshToken,
					transport: "body",
				})
			).kind,
		).toBe("invalid");
	});

	it("names a browser from the device name it is given, unless the operator named it", async () => {
		const { auth } = testAuth();
		const unnamed = await auth.createPairing();
		const named = await auth.createPairing("Kitchen iPad");
		if (unnamed.kind !== "ok" || named.kind !== "ok") throw new Error();
		await auth.redeem({ ...unnamed, deviceName: "Safari on Mac", transport: "cookie" });
		await auth.redeem({ ...named, deviceName: "Safari on iPad", transport: "cookie" });
		expect(auth.list().map((session) => session.label)).toEqual(["Safari on Mac", "Kitchen iPad"]);
	});

	it("stops at 8 waiting pairings", async () => {
		const { auth } = testAuth();
		for (let index = 0; index < 8; index += 1) expect((await auth.createPairing()).kind).toBe("ok");
		expect((await auth.createPairing()).kind).toBe("too-many");
	});
});

describe("authenticate", () => {
	it("accepts a session's auth token from a cookie, a header or a socket", async () => {
		const { auth } = testAuth();
		const { redeemed } = await pairDevice(auth);
		for (const via of ["cookie", "header", "socket"] as const) {
			expect(
				await auth.authenticate({ token: redeemed.authToken, via }, { sameMachine: false }),
			).toMatchObject({
				kind: "session",
				sessionId: redeemed.sessionId,
				via,
			});
		}
	});

	it("refuses a pairing link's tokens and a refresh token as an auth token", async () => {
		const { auth } = testAuth();
		const pairing = await auth.createPairing();
		if (pairing.kind !== "ok") throw new Error();
		expect(
			await auth.authenticate({ token: pairing.authToken, via: "header" }, { sameMachine: true }),
		).toEqual({ kind: "anonymous", reason: "invalid" });
		const { redeemed } = await pairDevice(auth);
		expect(
			await auth.authenticate(
				{ token: redeemed.refreshToken, via: "cookie" },
				{ sameMachine: true },
			),
		).toEqual({ kind: "anonymous", reason: "invalid" });
	});

	it("says missing, expired and ended", async () => {
		const { auth, clock } = testAuth();
		const { redeemed } = await pairDevice(auth);
		expect(await auth.authenticate(undefined, { sameMachine: true })).toEqual({
			kind: "anonymous",
			reason: "missing",
		});
		clock.advance(3600);
		expect(
			await auth.authenticate({ token: redeemed.authToken, via: "cookie" }, { sameMachine: false }),
		).toEqual({ kind: "anonymous", reason: "expired" });
		const refreshed = await auth.refresh(redeemed.refreshToken);
		if (refreshed.kind !== "ok") throw new Error();
		auth.end(redeemed.sessionId);
		expect(
			await auth.authenticate(
				{ token: refreshed.authToken, via: "cookie" },
				{ sameMachine: false },
			),
		).toEqual({ kind: "anonymous", reason: "ended" });
	});

	it("accepts a CLI token only from the Authorization header on a same-machine connection", async () => {
		const { auth, key, clock } = testAuth();
		const token = await mintCliToken(key, clock.now());
		expect(await auth.authenticate({ token, via: "header" }, { sameMachine: true })).toEqual({
			kind: "cli",
		});
		expect((await auth.authenticate({ token, via: "header" }, { sameMachine: false })).kind).toBe(
			"anonymous",
		);
		expect((await auth.authenticate({ token, via: "cookie" }, { sameMachine: true })).kind).toBe(
			"anonymous",
		);
		expect((await auth.authenticate({ token, via: "socket" }, { sameMachine: true })).kind).toBe(
			"anonymous",
		);
		const longLived = await sign(key, { use: "c", iat: clock.now(), exp: clock.now() + 3600 });
		expect(
			(await auth.authenticate({ token: longLived, via: "header" }, { sameMachine: true })).kind,
		).toBe("anonymous");
		clock.advance(60);
		expect(await auth.authenticate({ token, via: "header" }, { sameMachine: true })).toEqual({
			kind: "anonymous",
			reason: "expired",
		});
	});
});

describe("refresh", () => {
	it("returns a new 1 hour auth token and the same refresh token (fixed refresh, R1)", async () => {
		const { auth, key, clock } = testAuth();
		const { redeemed } = await pairDevice(auth);
		clock.advance(3700);
		const refreshed = await auth.refresh(redeemed.refreshToken);
		if (refreshed.kind !== "ok") throw new Error(refreshed.kind);
		expect(refreshed.refreshToken).toBe(redeemed.refreshToken);
		expect(refreshed.authTokenExpiresIn).toBe(3600);
		expect(refreshed.refreshTokenExpiresIn).toBe(86_400 - 3700);
		const claims = await claimsOf(refreshed.authToken, key, clock.now());
		expect(claims.exp - claims.iat).toBe(3600);
		expect(auth.list()[0].lastRefreshAt).toBe(clock.now());
	});

	it("never issues an auth token past the refresh token's expiry, and ends 24 hours after pairing", async () => {
		const { auth, clock } = testAuth();
		const { redeemed } = await pairDevice(auth);
		clock.advance(86_400 - 600);
		const refreshed = await auth.refresh(redeemed.refreshToken);
		if (refreshed.kind !== "ok") throw new Error();
		expect(refreshed.authTokenExpiresIn).toBe(600);
		clock.advance(600);
		expect((await auth.refresh(redeemed.refreshToken)).kind).toBe("unauthorized");
		expect(auth.list()).toEqual([]);
	});

	it("refuses an auth token, a pairing link's refresh token and an ended session's token", async () => {
		const { auth } = testAuth();
		const pairing = await auth.createPairing();
		if (pairing.kind !== "ok") throw new Error();
		expect((await auth.refresh(pairing.refreshToken)).kind).toBe("unauthorized");
		const { redeemed } = await pairDevice(auth);
		expect((await auth.refresh(redeemed.authToken)).kind).toBe("unauthorized");
		auth.revoke("all");
		expect((await auth.refresh(redeemed.refreshToken)).kind).toBe("unauthorized");
	});

	describe("sliding refresh", () => {
		it("rotates the refresh token, accepts the old one for 60 seconds and ends the session on reuse after", async () => {
			const { auth, clock } = testAuth({ slides: true });
			const ended = vi.fn();
			auth.onSessionEnded(ended);
			const { redeemed } = await pairDevice(auth);
			clock.advance(100);
			const first = await auth.refresh(redeemed.refreshToken);
			if (first.kind !== "ok") throw new Error();
			expect(first.refreshToken).not.toBe(redeemed.refreshToken);
			expect(first.refreshTokenExpiresIn).toBe(86_400);
			clock.advance(30);
			expect((await auth.refresh(redeemed.refreshToken)).kind).toBe("ok");
			clock.advance(31);
			expect((await auth.refresh(redeemed.refreshToken)).kind).toBe("unauthorized");
			expect(ended).toHaveBeenCalledWith(redeemed.sessionId);
			expect((await auth.refresh(first.refreshToken)).kind).toBe("unauthorized");
		});
	});
});

describe("ending sessions", () => {
	it("calls onSessionEnded for unpair, unpair --all and rotation", async () => {
		const { auth } = testAuth();
		const ended: string[] = [];
		auth.onSessionEnded((id) => ended.push(id));
		const one = (await pairDevice(auth)).redeemed.sessionId;
		const two = (await pairDevice(auth)).redeemed.sessionId;
		const three = (await pairDevice(auth)).redeemed.sessionId;
		expect(auth.revoke(new Set([one, "AAAAAAAAAAAAAAAA"]))).toEqual({ ended: [one] });
		expect(auth.end(two)).toEqual({ ended: true });
		expect(auth.end(two)).toEqual({ ended: false });
		const rotated = await auth.rotateKey();
		expect(rotated.kind).toBe("ok");
		expect(ended).toEqual([one, two, three]);
	});

	it("rotation replaces the key so old tokens fail, and keeps the old key when the new one cannot be kept", async () => {
		const { auth, persisted } = testAuth();
		const { redeemed } = await pairDevice(auth);
		const oldKid = auth.keyId();
		const rotated = await auth.rotateKey();
		if (rotated.kind !== "ok") throw new Error();
		expect(rotated.keyId).not.toBe(oldKid);
		expect(persisted).toHaveLength(1);
		expect(
			(await auth.authenticate({ token: redeemed.authToken, via: "header" }, { sameMachine: true }))
				.kind,
		).toBe("anonymous");

		const failing = new AuthService({
			key: generateSigningKey(),
			sessions: memorySessionStore(),
			persistKey: async () => ({ kind: "unavailable", message: "keychain locked" }),
		});
		const before = failing.keyId();
		expect(await failing.rotateKey()).toEqual({ kind: "unavailable", message: "keychain locked" });
		expect(failing.keyId()).toBe(before);
	});
});

describe("the session list", () => {
	it("survives a restart with the same key and store (R4)", async () => {
		const sessions = memorySessionStore();
		const key = generateSigningKey();
		const clock = testClock();
		const first = testAuth({ key, sessions, clock });
		const { redeemed } = await pairDevice(first.auth);
		const second = testAuth({ key, sessions, clock });
		expect(
			(
				await second.auth.authenticate(
					{ token: redeemed.authToken, via: "cookie" },
					{ sameMachine: false },
				)
			).kind,
		).toBe("session");
		expect((await second.auth.refresh(redeemed.refreshToken)).kind).toBe("ok");
	});

	it("keeps one list per key", async () => {
		const sessions = memorySessionStore();
		const first = testAuth({ sessions });
		await pairDevice(first.auth);
		const other = testAuth({ sessions });
		expect(other.auth.list()).toEqual([]);
		expect(sessions.lists.get(first.key.kid)).toHaveLength(1);
	});

	it("holds no token and no key", async () => {
		const sessions = memorySessionStore();
		const { auth, key } = testAuth({ sessions });
		const { pairing, redeemed } = await pairDevice(auth);
		const saved = JSON.stringify([...sessions.lists.values()]);
		for (const token of [
			pairing.authToken,
			pairing.refreshToken,
			redeemed.authToken,
			redeemed.refreshToken,
		]) {
			expect(saved).not.toContain(token.split(".")[2]);
		}
		expect(saved).not.toContain(
			key.privateKey.export({ format: "der", type: "pkcs8" }).toString("base64url"),
		);
	});

	it("drops pairings past their window and sessions past their refresh expiry", async () => {
		const { auth, clock } = testAuth();
		await auth.createPairing();
		await pairDevice(auth);
		clock.advance(601);
		auth.prune();
		expect(auth.list().map((session) => session.state)).toEqual(["active"]);
		expect(auth.activeCount()).toBe(1);
		clock.advance(86_400);
		expect(auth.list()).toEqual([]);
	});
});
