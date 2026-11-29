import { expect, it } from "vitest";
import { assert, property, stringMatching, constantFrom } from "fast-check";
import { buildPairUrl, readPairQuery } from "../pairing";

const code = stringMatching(/^[A-Za-z0-9_-]{22}$/);

it("readPairQuery reads back the code buildPairUrl wrote, and the link holds nothing else", () => {
	assert(
		property(
			code,
			constantFrom("https://box.tail1.ts.net", "http://127.0.0.1:4040", "http://localhost:5173"),
			(value, origin) => {
				const url = new URL(buildPairUrl(origin, value));
				expect(url.origin).toBe(origin);
				expect(url.pathname).toBe("/pair");
				expect([...url.searchParams.keys()]).toEqual(["code"]);
				expect(readPairQuery(url.search)).toBe(value);
			},
		),
	);
});

it("reads nothing from a query without a well-formed code, or with the old token parameters", () => {
	expect(readPairQuery("")).toBeUndefined();
	expect(readPairQuery("?code=short")).toBeUndefined();
	expect(readPairQuery(`?code=${"a".repeat(23)}`)).toBeUndefined();
	expect(readPairQuery(`?code=${"a".repeat(21)}%2F`)).toBeUndefined();
	expect(
		readPairQuery(`?auth_token=${"a".repeat(120)}&refresh_token=${"r".repeat(120)}`),
	).toBeUndefined();
});
