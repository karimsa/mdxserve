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
	it("verifies its own token and returns the claims", () => {
		expect(verify(key, sign(key, claims), NOW)).toEqual({ kind: "ok", claims });
	});

	it("verifies with the public key only (K1)", () => {
		const publicOnly = { ...key, privateKey: undefined as never };
		expect(verify(publicOnly, sign(key, claims), NOW).kind).toBe("ok");
	});

	it("has one fixed header naming EdDSA and the key id", () => {
		const header = JSON.parse(Buffer.from(sign(key, claims).split(".")[0], "base64url").toString());
		expect(header).toEqual({ alg: "EdDSA", kid: key.kid });
		expect(key.kid).toMatch(/^[A-Za-z0-9_-]{8}$/);
	});

	it("refuses a token of another key", () => {
		expect(verify(key, sign(generateSigningKey(), claims), NOW)).toEqual({ kind: "invalid" });
	});

	it("refuses another algorithm, an unsigned token and an extra header field", () => {
		const payload = claims;
		for (const header of [
			{ alg: "none", kid: key.kid },
			{ alg: "HS256", kid: key.kid },
			{ alg: "EdDSA", kid: key.kid, typ: "JWT" },
			{ kid: key.kid, alg: "EdDSA" },
			{ alg: "EdDSA", kid: "otherkid" },
		]) {
			expect(verify(key, forge(key, header, payload), NOW), JSON.stringify(header)).toEqual({
				kind: "invalid",
			});
		}
		expect(verify(key, `${b64({ alg: "none" })}.${b64(payload)}.`, NOW)).toEqual({
			kind: "invalid",
		});
		// HS256 keyed with the public key: the classic confusion attack.
		const input = `${b64({ alg: "HS256", kid: key.kid })}.${b64(payload)}`;
		const hmac = createHmac("sha256", key.publicKey.export({ format: "pem", type: "spki" })).update(
			input,
		);
		expect(verify(key, `${input}.${hmac.digest("base64url")}`, NOW)).toEqual({ kind: "invalid" });
	});

	it("refuses an altered payload or signature, and malformed base64", () => {
		const [header, payload, signature] = sign(key, claims).split(".");
		const tampered = b64({ ...claims, gen: 0 });
		expect(verify(key, `${header}.${tampered}.${signature}`, NOW)).toEqual({ kind: "invalid" });
		const flipped =
			signature.slice(0, -2) + (signature.at(-2) === "A" ? "B" : "A") + signature.at(-1);
		expect(verify(key, `${header}.${payload}.${flipped}`, NOW)).toEqual({ kind: "invalid" });
		expect(verify(key, `${header}.${payload}=.${signature}`, NOW)).toEqual({ kind: "invalid" });
		expect(verify(key, `${header}.${payload}.${signature}.x`, NOW)).toEqual({ kind: "invalid" });
		expect(verify(key, "", NOW)).toEqual({ kind: "invalid" });
	});

	it("refuses claims that are not exactly one of the three token types", () => {
		for (const payload of [
			{ ...claims, use: "x" },
			{ ...claims, extra: 1 },
			{ use: "r", sid: claims.sid, gen: 1, iat: NOW, exp: NOW + 10 },
			{ use: "c", sid: claims.sid, iat: NOW, exp: NOW + 10 },
			{ ...claims, exp: NOW + 0.5 },
			"not an object",
		]) {
			expect(verify(key, forge(key, { alg: "EdDSA", kid: key.kid }, payload), NOW).kind).toBe(
				"invalid",
			);
		}
	});

	it("says expired only for a genuine token past its exp, and refuses one issued in the future", () => {
		const token = sign(key, claims);
		expect(verify(key, token, NOW + 3600)).toEqual({ kind: "expired" });
		expect(verify(key, token, NOW - 1)).toEqual({ kind: "invalid" });
		expect(verify(generateSigningKey(), token, NOW + 3600)).toEqual({ kind: "invalid" });
		expect(verify(key, sign(key, { ...claims, exp: NOW }), NOW)).toEqual({ kind: "invalid" });
	});

	it("mints a CLI token that lives 60 seconds", () => {
		const verified = verify(key, mintCliToken(key, NOW), NOW);
		expect(verified).toEqual({ kind: "ok", claims: { use: "c", iat: NOW, exp: NOW + 60 } });
	});
});

describe("secrets", () => {
	it("round-trips a key through the stored form", () => {
		const secret = encodeSecret(key);
		expect(secret).toMatch(/^v1\.[A-Za-z0-9_-]{8}\.[A-Za-z0-9_-]+$/);
		const decoded = decodeSecret(secret);
		expect(decoded.kind).toBe("ok");
		if (decoded.kind !== "ok") return;
		expect(decoded.key.kid).toBe(key.kid);
		expect(verify(decoded.key, sign(key, claims), NOW).kind).toBe("ok");
	});

	it("refuses a secret with another key id, a truncated one and garbage, without repeating it", () => {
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

it("verifies a token in well under a millisecond (N2)", () => {
	const token = sign(key, claims);
	const runs = 2000;
	const start = performance.now();
	for (let run = 0; run < runs; run += 1) verify(key, token, NOW);
	expect((performance.now() - start) / runs).toBeLessThan(1);
});

it("makes ids a command line never reads as an option", () => {
	// `mdxserve unpair <id>`: an id that starts with "-" would be taken for a flag.
	for (let run = 0; run < 4000; run += 1) {
		const id = randomId();
		expect(id).toMatch(/^[A-Za-z0-9_][A-Za-z0-9_-]{15}$/);
	}
});
