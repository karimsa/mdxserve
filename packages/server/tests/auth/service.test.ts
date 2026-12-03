import { describe, expect, it, vi } from "vitest";
import { generateSigningKey, sign, verify } from "../../src/auth/jwt.js";
import { AuthService } from "../../src/auth/service.js";
import { hashSecret } from "../../src/auth/secrets.js";
import { REFRESH_TOKEN_SECONDS } from "../../src/auth/policy.js";
import {
	memoryPairedDeviceStore,
	pairDevice,
	TEST_CLI_CREDENTIAL,
	testAuth,
	testClock,
} from "../helpers/auth.js";

const DAYS_30 = 30 * 86_400;

async function claimsOf(token: string, key: Parameters<typeof verify>[0], now: number) {
	const verified = await verify(key, token, now);
	if (verified.kind !== "ok") throw new Error(`token ${verified.kind}`);
	return verified.claims;
}

function startPairing(auth: AuthService, label?: string) {
	const pairing = auth.createPairing(label);
	if (pairing.kind !== "ok") throw new Error("pairing refused");
	return pairing;
}

describe("pairing", () => {
	it("issues a one-time code of 128 random bits, valid 10 minutes, and keeps only its hash", async () => {
		const pairedDevices = memoryPairedDeviceStore();
		const { auth, key } = testAuth({ pairedDevices });
		const pairing = startPairing(auth, "Phone");
		expect(pairing.code).toMatch(/^[A-Za-z0-9_-]{22}$/);
		expect(pairing.expiresInSeconds).toBe(600);
		expect(auth.pairingStatus(pairing.pairedDeviceId)).toEqual({
			state: "pending",
			label: "Phone",
		});
		const saved = JSON.stringify([...pairedDevices.lists.get(key.kid)!]);
		expect(saved).not.toContain(pairing.code);
		expect(saved).toContain(hashSecret(pairing.code));
		expect(startPairing(auth).code).not.toBe(pairing.code);
	});

	it("redeems the code once for a 1 hour auth token and a 30 day refresh token (P3, P4, P10)", async () => {
		const { auth, key, clock } = testAuth();
		const { pairing, redeemed } = await pairDevice(auth);
		expect(redeemed.authTokenExpiresIn).toBe(3600);
		expect(redeemed.refreshTokenExpiresIn).toBe(DAYS_30);
		const authClaims = await claimsOf(redeemed.authToken, key, clock.now());
		expect(authClaims).toMatchObject({ use: "a", sid: pairing.pairedDeviceId });
		expect(authClaims.exp - authClaims.iat).toBe(3600);
		const refreshClaims = await claimsOf(redeemed.refreshToken, key, clock.now());
		expect(refreshClaims.exp - refreshClaims.iat).toBe(DAYS_30);
		const again = await auth.redeem({ code: pairing.code, transport: "body" });
		expect(again.kind).toBe("used");
		expect(auth.pairingStatus(pairing.pairedDeviceId)).toEqual({
			state: "paired",
			label: "Test device",
			redeemedFrom: "100.64.0.9",
		});
	});

	it("refuses a code 10 minutes after it was issued (P11), and redeems one a second before", async () => {
		const { auth, clock } = testAuth();
		const late = startPairing(auth);
		const early = startPairing(auth);
		clock.advance(599);
		expect((await auth.redeem({ code: early.code, transport: "cookie" })).kind).toBe("ok");
		clock.advance(1);
		expect((await auth.redeem({ code: late.code, transport: "cookie" })).kind).toBe("expired");
		clock.advance(1);
		auth.prune();
		expect(auth.pairingStatus(late.pairedDeviceId)).toEqual({ state: "expired" });
	});

	it("refuses a code it never issued, and a code of another server", async () => {
		const { auth } = testAuth();
		const pairing = startPairing(auth);
		const foreign = startPairing(testAuth().auth);
		const flipped = (pairing.code[0] === "A" ? "B" : "A") + pairing.code.slice(1);
		for (const code of [foreign.code, flipped, "A".repeat(22), ""]) {
			expect((await auth.redeem({ code, transport: "body" })).kind).toBe("invalid");
		}
		// A failed attempt spends nothing.
		expect((await auth.redeem({ code: pairing.code, transport: "body" })).kind).toBe("ok");
	});

	it("names a browser from the device name it is given, unless the operator named it", async () => {
		const { auth } = testAuth();
		const unnamed = startPairing(auth);
		const named = startPairing(auth, "Kitchen iPad");
		await auth.redeem({ code: unnamed.code, deviceName: "Safari on Mac", transport: "cookie" });
		await auth.redeem({ code: named.code, deviceName: "Safari on iPad", transport: "cookie" });
		expect(auth.list().map((pairedDevice) => pairedDevice.label)).toEqual([
			"Safari on Mac",
			"Kitchen iPad",
		]);
	});

	it("stops at 8 waiting pairings", async () => {
		const { auth } = testAuth();
		for (let index = 0; index < 8; index += 1) expect(auth.createPairing().kind).toBe("ok");
		expect(auth.createPairing().kind).toBe("too-many");
	});
});

describe("authenticate", () => {
	it("accepts a paired device's auth token from a cookie, a header or a socket", async () => {
		const { auth } = testAuth();
		const { redeemed } = await pairDevice(auth);
		for (const via of ["cookie", "header", "socket"] as const) {
			expect(
				await auth.authenticate({ token: redeemed.authToken, via }, { sameMachine: false }),
			).toMatchObject({ kind: "paired-device", pairedDeviceId: redeemed.pairedDeviceId, via });
		}
	});

	it("refuses a refresh token as an auth token", async () => {
		const { auth } = testAuth();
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
		auth.end(redeemed.pairedDeviceId);
		expect(
			await auth.authenticate(
				{ token: refreshed.authToken, via: "cookie" },
				{ sameMachine: false },
			),
		).toEqual({ kind: "anonymous", reason: "ended" });
	});

	it("accepts the CLI credential only on a same-machine connection, and only the right one", async () => {
		const { auth } = testAuth();
		expect(
			await auth.authenticate({ cliCredential: TEST_CLI_CREDENTIAL }, { sameMachine: true }),
		).toEqual({
			kind: "cli",
		});
		expect(
			(await auth.authenticate({ cliCredential: TEST_CLI_CREDENTIAL }, { sameMachine: false }))
				.kind,
		).toBe("anonymous");
		const wrong = TEST_CLI_CREDENTIAL.slice(0, -1) + "1";
		expect((await auth.authenticate({ cliCredential: wrong }, { sameMachine: true })).kind).toBe(
			"anonymous",
		);
		const noCredential = new AuthService({
			mode: "code",
			key: generateSigningKey(),
			pairedDevices: memoryPairedDeviceStore(),
			persistKey: async () => ({ kind: "ok" }),
		});
		expect(
			(
				await noCredential.authenticate(
					{ cliCredential: TEST_CLI_CREDENTIAL },
					{ sameMachine: true },
				)
			).kind,
		).toBe("anonymous");
	});

	it("refuses a token in the shape of the old CLI token", async () => {
		const { auth, key, clock } = testAuth();
		const { SignJWT } = await import("jose");
		const old = await new SignJWT({ use: "c" })
			.setProtectedHeader({ alg: "EdDSA", kid: key.kid })
			.setIssuedAt(clock.now())
			.setExpirationTime(clock.now() + 60)
			.sign(key.privateKey);
		expect(
			(await auth.authenticate({ token: old, via: "header" }, { sameMachine: true })).kind,
		).toBe("anonymous");
	});
});

describe("refresh", () => {
	it("returns a new 1 hour auth token and a new 30 day refresh token that replaces the old one (R1, R5)", async () => {
		const { auth, key, clock } = testAuth();
		const { redeemed } = await pairDevice(auth);
		clock.advance(3700);
		const refreshed = await auth.refresh(redeemed.refreshToken);
		if (refreshed.kind !== "ok") throw new Error(refreshed.kind);
		expect(refreshed.refreshToken).not.toBe(redeemed.refreshToken);
		expect(refreshed.authTokenExpiresIn).toBe(3600);
		expect(refreshed.refreshTokenExpiresIn).toBe(DAYS_30);
		const claims = await claimsOf(refreshed.refreshToken, key, clock.now());
		expect(claims.exp - claims.iat).toBe(REFRESH_TOKEN_SECONDS);
		expect(auth.list()[0].lastRefreshAt).toBe(clock.now());
		expect(auth.list()[0].refreshExpiresAt).toBe(clock.now() + DAYS_30);
	});

	it("keeps a device used once a month paired, and ends one left for 30 days", async () => {
		const { auth, clock } = testAuth();
		let { refreshToken } = (await pairDevice(auth)).redeemed;
		for (let month = 0; month < 6; month += 1) {
			clock.advance(DAYS_30 - 60);
			const refreshed = await auth.refresh(refreshToken);
			if (refreshed.kind !== "ok") throw new Error(`month ${month}`);
			refreshToken = refreshed.refreshToken;
		}
		clock.advance(DAYS_30);
		expect((await auth.refresh(refreshToken)).kind).toBe("unauthorized");
		expect(auth.list()).toEqual([]);
	});

	it("accepts the replaced refresh token for 60 seconds, and ends the paired device on its reuse after (R5)", async () => {
		const { auth, clock } = testAuth();
		const ended = vi.fn();
		auth.onPairedDeviceEnded(ended);
		const { redeemed } = await pairDevice(auth);
		clock.advance(100);
		const first = await auth.refresh(redeemed.refreshToken);
		if (first.kind !== "ok") throw new Error();
		clock.advance(30);
		expect((await auth.refresh(redeemed.refreshToken)).kind).toBe("ok");
		clock.advance(31);
		expect((await auth.refresh(redeemed.refreshToken)).kind).toBe("unauthorized");
		expect(ended).toHaveBeenCalledWith(redeemed.pairedDeviceId);
		expect((await auth.refresh(first.refreshToken)).kind).toBe("unauthorized");
		expect(
			(await auth.authenticate({ token: first.authToken, via: "cookie" }, { sameMachine: false }))
				.kind,
		).toBe("anonymous");
	});

	it("ends the paired device when a refresh token two or more refreshes old comes back (R5)", async () => {
		const { auth, clock } = testAuth();
		const { redeemed } = await pairDevice(auth);
		const first = await auth.refresh(redeemed.refreshToken);
		if (first.kind !== "ok") throw new Error();
		const second = await auth.refresh(first.refreshToken);
		if (second.kind !== "ok") throw new Error();
		clock.advance(1);
		// Still inside the grace of the latest refresh, but the oldest token is not the one it replaced.
		expect((await auth.refresh(redeemed.refreshToken)).kind).toBe("unauthorized");
		expect(auth.list()).toEqual([]);
		expect((await auth.refresh(second.refreshToken)).kind).toBe("unauthorized");
	});

	it("never issues an auth token past the refresh token's expiry", async () => {
		const { auth, clock } = testAuth();
		const { redeemed } = await pairDevice(auth);
		clock.advance(DAYS_30 - 600);
		const refreshed = await auth.refresh(redeemed.refreshToken);
		if (refreshed.kind !== "ok") throw new Error();
		expect(refreshed.authTokenExpiresIn).toBe(3600);
	});

	it("refuses an auth token and an ended paired device's token", async () => {
		const { auth } = testAuth();
		const { redeemed } = await pairDevice(auth);
		expect((await auth.refresh(redeemed.authToken)).kind).toBe("unauthorized");
		auth.revoke("all");
		expect((await auth.refresh(redeemed.refreshToken)).kind).toBe("unauthorized");
	});

	it("refuses a refresh token signed for a paired device that does not exist", async () => {
		const { auth, key, clock } = testAuth();
		const forged = await sign(key, {
			use: "r",
			sid: "AAAAAAAAAAAAAAAA",
			jti: "BBBBBBBBBBBBBBBB",
			iat: clock.now(),
			exp: clock.now() + 60,
		});
		expect((await auth.refresh(forged)).kind).toBe("unauthorized");
	});
});

describe("ending pairedDevices", () => {
	it("calls onPairedDeviceEnded for unpair, unpair --all and rotation", async () => {
		const { auth } = testAuth();
		const ended: string[] = [];
		auth.onPairedDeviceEnded((id) => ended.push(id));
		const one = (await pairDevice(auth)).redeemed.pairedDeviceId;
		const two = (await pairDevice(auth)).redeemed.pairedDeviceId;
		const three = (await pairDevice(auth)).redeemed.pairedDeviceId;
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
			mode: "code",
			key: generateSigningKey(),
			pairedDevices: memoryPairedDeviceStore(),
			persistKey: async () => ({ kind: "unavailable", message: "keychain locked" }),
		});
		const before = failing.keyId();
		expect(await failing.rotateKey()).toEqual({ kind: "unavailable", message: "keychain locked" });
		expect(failing.keyId()).toBe(before);
	});
});

describe("the paired device list", () => {
	it("survives a restart with the same key and store (R4)", async () => {
		const pairedDevices = memoryPairedDeviceStore();
		const key = generateSigningKey();
		const clock = testClock();
		const first = testAuth({ key, pairedDevices, clock });
		const { redeemed } = await pairDevice(first.auth);
		const second = testAuth({ key, pairedDevices, clock });
		expect(
			(
				await second.auth.authenticate(
					{ token: redeemed.authToken, via: "cookie" },
					{ sameMachine: false },
				)
			).kind,
		).toBe("paired-device");
		expect((await second.auth.refresh(redeemed.refreshToken)).kind).toBe("ok");
	});

	it("keeps one list per key", async () => {
		const pairedDevices = memoryPairedDeviceStore();
		const first = testAuth({ pairedDevices });
		await pairDevice(first.auth);
		const other = testAuth({ pairedDevices });
		expect(other.auth.list()).toEqual([]);
		expect(pairedDevices.lists.get(first.key.kid)).toHaveLength(1);
	});

	it("holds no token and no key", async () => {
		const pairedDevices = memoryPairedDeviceStore();
		const { auth, key } = testAuth({ pairedDevices });
		const { pairing, redeemed } = await pairDevice(auth);
		const saved = JSON.stringify([...pairedDevices.lists.values()]);
		expect(saved).not.toContain(pairing.code);
		for (const token of [redeemed.authToken, redeemed.refreshToken]) {
			expect(saved).not.toContain(token.split(".")[2]);
		}
		expect(saved).not.toContain(
			key.privateKey.export({ format: "der", type: "pkcs8" }).toString("base64url"),
		);
	});

	it("drops pairings past their window and pairedDevices past their refresh expiry", async () => {
		const { auth, clock } = testAuth();
		auth.createPairing();
		await pairDevice(auth);
		clock.advance(601);
		auth.prune();
		expect(auth.list().map((pairedDevice) => pairedDevice.state)).toEqual(["active"]);
		expect(auth.activeCount()).toBe(1);
		clock.advance(DAYS_30);
		expect(auth.list()).toEqual([]);
	});
});

describe("auth mode open", () => {
	const redeemOpen = (auth: AuthService, from = "10.0.0.5") =>
		auth.redeem({ from, transport: "body", deviceName: "Phone" });

	it("pairs a device that sends no code, with no code hash saved", async () => {
		const pairedDevices = memoryPairedDeviceStore();
		const { auth, key } = testAuth({ mode: "open", pairedDevices });
		const redeemed = await redeemOpen(auth);
		if (redeemed.kind !== "ok") throw new Error(redeemed.kind);
		expect(auth.list()).toEqual([
			expect.objectContaining({ label: "Phone", state: "active", redeemedFrom: "10.0.0.5" }),
		]);
		expect(pairedDevices.lists.get(key.kid)![0].codeHash).toBeUndefined();
		const caller = await auth.authenticate(
			{ token: redeemed.authToken, via: "header" },
			{ sameMachine: false },
		);
		expect(caller.kind).toBe("paired-device");
	});

	it("says wrong-mode to a code sent to open, and to no code sent to code", async () => {
		const { auth: open } = testAuth({ mode: "open" });
		const withCode = await open.redeem({ code: "A".repeat(22), transport: "body" });
		expect(withCode).toMatchObject({ kind: "wrong-mode" });
		const { auth: code } = testAuth({ mode: "code" });
		expect(await code.redeem({ transport: "body" })).toMatchObject({ kind: "wrong-mode" });
		expect(open.list()).toEqual([]);
	});

	it("refuses a sixth codeless redeem from one address in 60 seconds, and the first after the window", async () => {
		const { auth, clock } = testAuth({ mode: "open" });
		for (let index = 0; index < 5; index += 1) expect((await redeemOpen(auth)).kind).toBe("ok");
		expect((await redeemOpen(auth)).kind).toBe("rate-limited");
		expect((await redeemOpen(auth, "10.0.0.6")).kind).toBe("ok");
		clock.advance(60);
		expect((await redeemOpen(auth)).kind).toBe("ok");
	});

	it("refuses the 33rd paired device with too-many", async () => {
		const { auth } = testAuth({ mode: "open" });
		for (let index = 0; index < 32; index += 1)
			expect((await redeemOpen(auth, `10.0.1.${index}`)).kind).toBe("ok");
		expect(await redeemOpen(auth, "10.0.2.1")).toMatchObject({ kind: "too-many" });
		expect(auth.activeCount()).toBe(32);
	});

	it("refuses createPairing and pairingStatus, which need a pairing code", () => {
		const { auth } = testAuth({ mode: "open" });
		expect(auth.createPairing("Phone")).toMatchObject({ kind: "wrong-mode" });
		expect(auth.pairingStatus("A".repeat(16))).toMatchObject({ state: "wrong-mode" });
	});

	it("logs a refused redeem once a minute per address", async () => {
		const lines: string[] = [];
		const { auth, clock } = testAuth({ mode: "open", log: (line) => lines.push(line) });
		for (let index = 0; index < 8; index += 1) await redeemOpen(auth);
		expect(lines).toHaveLength(1);
		expect(lines[0]).toContain("10.0.0.5");
		expect(lines[0]).toContain("rate-limited");
		clock.advance(30);
		await redeemOpen(auth);
		expect(lines).toHaveLength(1);
		clock.advance(31);
		for (let index = 0; index < 8; index += 1) await redeemOpen(auth);
		expect(lines).toHaveLength(2);
	});

	it("words an ended pairing for the mode, both starting with the prefix the web client matches", async () => {
		for (const mode of ["code", "open"] as const) {
			const { auth } = testAuth({ mode });
			const refreshed = await auth.refresh("not-a-token");
			if (refreshed.kind !== "unauthorized") throw new Error();
			expect(refreshed.message.startsWith("This pairing has ended")).toBe(true);
			expect(refreshed.message.includes("mdxserve devices pair")).toBe(mode === "code");
		}
	});
});
