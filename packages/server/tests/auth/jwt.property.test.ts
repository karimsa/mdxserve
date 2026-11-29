import { expect, it } from "vitest";
import {
	assert,
	constantFrom,
	integer,
	oneof,
	asyncProperty,
	record,
	stringMatching,
	nat,
	tuple,
} from "fast-check";
import { generateSigningKey, sign, verify, type TokenClaims } from "../../src/auth/jwt.js";

const key = generateSigningKey();
const otherKeys = [generateSigningKey(), generateSigningKey(), generateSigningKey()];
const id = stringMatching(/^[A-Za-z0-9_-]{16}$/);
const times = tuple(
	integer({ min: 1_700_000_000, max: 1_900_000_000 }),
	integer({ min: 1, max: 100_000 }),
).map(([iat, life]) => ({ iat, exp: iat + life }));
const claimsArbitrary = oneof(
	record({ sid: id, gen: constantFrom(0 as const, 1 as const), times }).map(
		({ sid, gen, times: span }): TokenClaims => ({ use: "a", sid, gen, ...span }),
	),
	record({ sid: id, jti: id, gen: constantFrom(0 as const, 1 as const), times }).map(
		({ sid, jti, gen, times: span }): TokenClaims => ({ use: "r", sid, jti, gen, ...span }),
	),
	times.map((span): TokenClaims => ({ use: "c", ...span })),
);

it("verify(sign(claims)) returns the claims while the token is live", async () => {
	await assert(
		asyncProperty(claimsArbitrary, async (claims) => {
			expect(await verify(key, await sign(key, claims), claims.iat)).toEqual({
				kind: "ok",
				claims,
			});
		}),
	);
});

it("a token with any one character changed never verifies", async () => {
	await assert(
		asyncProperty(
			claimsArbitrary,
			nat(),
			constantFrom(..."ABCabc012_-."),
			async (claims, position, replacement) => {
				const token = await sign(key, claims);
				const index = position % token.length;
				if (token[index] === replacement) return;
				const changed = token.slice(0, index) + replacement + token.slice(index + 1);
				expect((await verify(key, changed, claims.iat)).kind).toBe("invalid");
			},
		),
	);
});

it("a token never verifies under another key", async () => {
	await assert(
		asyncProperty(claimsArbitrary, constantFrom(...otherKeys), async (claims, other) => {
			expect((await verify(other, await sign(key, claims), claims.iat)).kind).toBe("invalid");
			expect((await verify(key, await sign(other, claims), claims.iat)).kind).toBe("invalid");
		}),
	);
});
