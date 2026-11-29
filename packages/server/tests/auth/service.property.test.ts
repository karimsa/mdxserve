import { expect, it } from "vitest";
import {
	assert,
	constantFrom,
	integer,
	oneof,
	property,
	record,
	stringMatching,
	string,
	constant,
} from "fast-check";
import { encodeSecret, generateSigningKey, sign, type TokenClaims } from "../../src/auth/jwt.js";
import { pairDevice, testAuth } from "../helpers/auth.js";

const id = stringMatching(/^[A-Za-z0-9_-]{16}$/);
const service = testAuth();
const { redeemed } = pairDevice(service.auth);
const strangers = [generateSigningKey(), service.key];

const forgedClaims = oneof(
	record({
		sid: oneof(id, constant(redeemed.sessionId)),
		gen: constantFrom(0 as const, 1 as const),
		life: integer({ min: 1, max: 7200 }),
	}).map(({ sid, gen, life }): TokenClaims => ({
		use: "a",
		sid,
		gen,
		iat: service.clock.now(),
		exp: service.clock.now() + life,
	})),
	record({
		sid: oneof(id, constant(redeemed.sessionId)),
		jti: id,
		life: integer({ min: 1, max: 7200 }),
	}).map(({ sid, jti, life }): TokenClaims => ({
		use: "r",
		sid,
		jti,
		gen: 1,
		iat: service.clock.now(),
		exp: service.clock.now() + life,
	})),
);

it("authenticates a session only with an auth token it issued for a session that is active now", () => {
	assert(
		property(
			forgedClaims,
			constantFrom(...strangers),
			constantFrom("cookie" as const, "header" as const, "socket" as const),
			constantFrom(false, true),
			(claims, signer, via, sameMachine) => {
				const caller = service.auth.authenticate(
					{ token: sign(signer, claims), via },
					{ sameMachine },
				);
				const legitimate =
					signer === service.key &&
					claims.use === "a" &&
					claims.gen === 1 &&
					claims.sid === redeemed.sessionId;
				expect(caller.kind === "session").toBe(legitimate);
				expect(caller.kind === "cli").toBe(false);
			},
		),
	);
});

it("never authenticates arbitrary strings", () => {
	assert(
		property(
			string({ maxLength: 600 }),
			constantFrom("cookie" as const, "header" as const),
			(token, via) => {
				expect(service.auth.authenticate({ token, via }, { sameMachine: true }).kind).toBe(
					"anonymous",
				);
				expect(service.auth.refresh(token).kind).toBe("unauthorized");
				const result = service.auth.redeem({
					authToken: token,
					refreshToken: token,
					transport: "body",
				});
				expect(result.kind).toBe("invalid");
			},
		),
	);
});

it("no result or message contains the private key", async () => {
	const { auth, key } = testAuth();
	const secret = encodeSecret(key);
	const der = secret.split(".")[2];
	const results: unknown[] = [];
	const pairing = auth.createPairing("Phone");
	results.push(pairing, auth.list(), auth.authenticate(undefined, { sameMachine: true }));
	if (pairing.kind === "ok") {
		results.push(
			auth.redeem({ ...pairing, transport: "cookie" }),
			auth.redeem({ ...pairing, transport: "cookie" }),
		);
		results.push(auth.pairingStatus(pairing.sessionId));
	}
	results.push(auth.refresh("garbage"), auth.revoke("all"), await auth.rotateKey());
	const text = JSON.stringify(results);
	expect(text).not.toContain(der);
	expect(text).not.toContain(der.slice(20, 60));
});
