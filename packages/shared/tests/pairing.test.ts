import { expect, it } from "vitest";
import { assert, property, stringMatching, constantFrom } from "fast-check";
import { buildPairUrl, readPairQuery } from "../pairing";

const token = stringMatching(/^[A-Za-z0-9_-]{40,80}\.[A-Za-z0-9_-]{60,180}\.[A-Za-z0-9_-]{86}$/);

it("readPairQuery reads back what buildPairUrl wrote", () => {
	assert(
		property(
			token,
			token,
			constantFrom("https://box.tail1.ts.net", "http://127.0.0.1:4040", "http://localhost:5173"),
			(authToken, refreshToken, origin) => {
				const url = new URL(buildPairUrl(origin, { authToken, refreshToken }));
				expect(url.origin).toBe(origin);
				expect(url.pathname).toBe("/pair");
				expect(readPairQuery(url.search)).toEqual({ authToken, refreshToken });
			},
		),
	);
});

it("reads nothing from a query that lacks a value or holds one out of bounds", () => {
	expect(readPairQuery("")).toBeUndefined();
	expect(readPairQuery(`?auth_token=${"a".repeat(120)}`)).toBeUndefined();
	expect(readPairQuery(`?auth_token=short&refresh_token=${"r".repeat(120)}`)).toBeUndefined();
	expect(
		readPairQuery(`?auth_token=${"a".repeat(600)}&refresh_token=${"r".repeat(120)}`),
	).toBeUndefined();
});
