import { createHmac, sign as signBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
	decodeSecret,
	encodeSecret,
	generateSigningKey,
	mintCliToken,
	randomId,
	sign,
	verify,
	type SigningKey,
	type TokenClaims,
} from "../../src/auth/jwt.js";

const NOW = 1_800_000_000;
const key = generateSigningKey();
const claims: TokenClaims = {
	use: "a",
	sid: "AAAAAAAAAAAAAAAA",
	gen: 1,
	iat: NOW,
	exp: NOW + 3600,
};

function b64(value: unknown): string {
	return Buffer.from(typeof value === "string" ? value : JSON.stringify(value)).toString(
		"base64url",
	);
}

/** A token with any header and payload, correctly signed by `signer`. */
function forge(signer: SigningKey, header: unknown, payload: unknown): string {
	const input = `${b64(header)}.${b64(payload)}`;
	return `${input}.${signBytes(null, Buffer.from(input), signer.privateKey).toString("base64url")}`;
}

describe("sign and verify", () => {
	it("verifies its own token and returns the claims", async () => {
		expect(await verify(key, await sign(key, claims), NOW)).toEqual({ kind: "ok", claims });
	});

	it("verifies with the public key only (K1)", async () => {
		const publicOnly = { ...key, privateKey: undefined as never };
		expect((await verify(publicOnly, await sign(key, claims), NOW)).kind).toBe("ok");
	});

	it("has one fixed header naming EdDSA and the key id", async () => {
		const header = JSON.parse(
			Buffer.from((await sign(key, claims)).split(".")[0], "base64url").toString(),
		);
		expect(header).toEqual({ alg: "EdDSA", kid: key.kid });
		expect(key.kid).toMatch(/^[A-Za-z0-9_-]{8}$/);
	});

	it("refuses a token of another key", async () => {
		expect(await verify(key, await sign(generateSigningKey(), claims), NOW)).toEqual({
			kind: "invalid",
		});
	});

	it("refuses another algorithm, an unsigned token and an extra header field", async () => {
		const payload = claims;
		for (const header of [
			{ alg: "none", kid: key.kid },
			{ alg: "HS256", kid: key.kid },
			{ alg: "EdDSA", kid: key.kid, typ: "JWT" },
			{ alg: "EdDSA", kid: "otherkid" },
		]) {
			expect(await verify(key, forge(key, header, payload), NOW), JSON.stringify(header)).toEqual({
				kind: "invalid",
			});
		}
		expect(await verify(key, `${b64({ alg: "none" })}.${b64(payload)}.`, NOW)).toEqual({
			kind: "invalid",
		});
		// HS256 keyed with the public key: the classic confusion attack.
		const input = `${b64({ alg: "HS256", kid: key.kid })}.${b64(payload)}`;
		const hmac = createHmac("sha256", key.publicKey.export({ format: "pem", type: "spki" })).update(
			input,
		);
		expect(await verify(key, `${input}.${hmac.digest("base64url")}`, NOW)).toEqual({
			kind: "invalid",
		});
	});

	it("refuses an altered payload or signature, and malformed base64", async () => {
		const [header, payload, signature] = (await sign(key, claims)).split(".");
		const tampered = b64({ ...claims, gen: 0 });
		expect(await verify(key, `${header}.${tampered}.${signature}`, NOW)).toEqual({
			kind: "invalid",
		});
		const flipped =
			signature.slice(0, -2) + (signature.at(-2) === "A" ? "B" : "A") + signature.at(-1);
		expect(await verify(key, `${header}.${payload}.${flipped}`, NOW)).toEqual({ kind: "invalid" });
		expect(await verify(key, `${header}.${payload}=.${signature}`, NOW)).toEqual({
			kind: "invalid",
		});
		expect(await verify(key, `${header}.${payload}.${signature}.x`, NOW)).toEqual({
			kind: "invalid",
		});
		expect(await verify(key, "", NOW)).toEqual({ kind: "invalid" });
	});

	it("refuses claims that are not exactly one of the three token types", async () => {
		for (const payload of [
			{ ...claims, use: "x" },
			{ ...claims, extra: 1 },
			{ use: "r", sid: claims.sid, gen: 1, iat: NOW, exp: NOW + 10 },
			{ use: "c", sid: claims.sid, iat: NOW, exp: NOW + 10 },
			{ ...claims, exp: NOW + 0.5 },
			"not an object",
		]) {
			expect(
				(await verify(key, forge(key, { alg: "EdDSA", kid: key.kid }, payload), NOW)).kind,
			).toBe("invalid");
		}
	});

	it("says expired only for a genuine token past its exp, and refuses one issued in the future", async () => {
		const token = await sign(key, claims);
		expect(await verify(key, token, NOW + 3600)).toEqual({ kind: "expired" });
		expect(await verify(key, token, NOW - 1)).toEqual({ kind: "invalid" });
		expect(await verify(generateSigningKey(), token, NOW + 3600)).toEqual({ kind: "invalid" });
		expect(await verify(key, await sign(key, { ...claims, exp: NOW }), NOW)).toEqual({
			kind: "invalid",
		});
	});

	it("mints a CLI token that lives 60 seconds", async () => {
		const verified = await verify(key, await mintCliToken(key, NOW), NOW);
		expect(verified).toEqual({ kind: "ok", claims: { use: "c", iat: NOW, exp: NOW + 60 } });
	});
});

describe("secrets", () => {
	it("round-trips a key through the stored form", async () => {
		const secret = encodeSecret(key);
		expect(secret).toMatch(/^v1\.[A-Za-z0-9_-]{8}\.[A-Za-z0-9_-]+$/);
		const decoded = decodeSecret(secret);
		expect(decoded.kind).toBe("ok");
		if (decoded.kind !== "ok") return;
		expect(decoded.key.kid).toBe(key.kid);
		expect((await verify(decoded.key, await sign(key, claims), NOW)).kind).toBe("ok");
	});

	it("refuses a secret with another key id, a truncated one and garbage, without repeating it", async () => {
		const secret = encodeSecret(key);
		const otherKid = secret.replace(/^v1\.[^.]+\./, "v1.AAAAAAAA.");
		for (const bad of [otherKid, secret.slice(0, -10), "v1.abc", "", "v2" + secret.slice(2)]) {
			const decoded = decodeSecret(bad);
			expect(decoded.kind).toBe("invalid");
			if (decoded.kind === "invalid" && bad.length > 20)
				expect(decoded.message).not.toContain(bad.slice(12, 40));
		}
	});
});

it("verifies a token in well under a millisecond (N2)", async () => {
	const token = await sign(key, claims);
	const runs = 2000;
	const start = performance.now();
	for (let run = 0; run < runs; run += 1) await verify(key, token, NOW);
	expect((performance.now() - start) / runs).toBeLessThan(1);
});

it("makes ids a command line never reads as an option", async () => {
	// `mdxserve unpair <id>`: an id that starts with "-" would be taken for a flag.
	for (let run = 0; run < 4000; run += 1) {
		const id = randomId();
		expect(id).toMatch(/^[A-Za-z0-9_][A-Za-z0-9_-]{15}$/);
	}
});

describe("what the JWT library is held to", () => {
	it("accepts only EdDSA, not jose's other name for the same Ed25519 signature", async () => {
		// jose would accept "Ed25519" for an Ed25519 key without the explicit allowlist.
		const token = forge(key, { alg: "Ed25519", kid: key.kid }, claims);
		expect(await verify(key, token, NOW)).toEqual({ kind: "invalid" });
	});

	it("requires iat and exp", async () => {
		const { SignJWT } = await import("jose");
		const { iat: _iat, exp: _exp, ...rest } = claims;
		const noTimes = await new SignJWT(rest)
			.setProtectedHeader({ alg: "EdDSA", kid: key.kid })
			.sign(key.privateKey);
		const noExp = await new SignJWT({ ...rest, iat: NOW })
			.setProtectedHeader({ alg: "EdDSA", kid: key.kid })
			.sign(key.privateKey);
		expect(await verify(key, noTimes, NOW)).toEqual({ kind: "invalid" });
		expect(await verify(key, noExp, NOW)).toEqual({ kind: "invalid" });
	});

	it("checks exp against the given clock with no tolerance", async () => {
		const token = await sign(key, { ...claims, exp: NOW + 1 });
		expect((await verify(key, token, NOW)).kind).toBe("ok");
		expect(await verify(key, token, NOW + 1)).toEqual({ kind: "expired" });
	});

	it("refuses an oversized or malformed token without throwing, and says nothing about it", async () => {
		const token = await sign(key, claims);
		for (const bad of [
			`${token}${"A".repeat(2000)}`,
			"x".repeat(5000),
			"a.b",
			"..",
			`${token}.`,
			"é.é.é",
		]) {
			const result = await verify(key, bad, NOW);
			expect(result).toEqual({ kind: "invalid" });
		}
	});

	it("never accepts the refresh token where an auth token is expected, by its use claim", async () => {
		const refresh = await sign(key, {
			use: "r",
			sid: claims.sid,
			jti: "BBBBBBBBBBBBBBBB",
			gen: 1,
			iat: NOW,
			exp: NOW + 60,
		});
		const verified = await verify(key, refresh, NOW);
		expect(verified.kind === "ok" && verified.claims.use).toBe("r");
	});
});
