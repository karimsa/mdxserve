import { describe, expect, it } from "vitest";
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

it("builds an address code from the origin and the server id, keeping nothing else", async () => {
	const { buildAddressUrl } = await import("../pairing");
	const id = "7f0c2c1e-9d3b-4c1a-8e52-0b6f6f1d2a90";
	expect(buildAddressUrl({ origin: "https://me:secret@box.ts.net:443/a?b#c", serverId: id })).toBe(
		`https://box.ts.net/#mdxserve=${id}`,
	);
	const url = new URL(buildAddressUrl({ origin: "http://[::1]:4040", serverId: id }));
	expect(url.pathname).toBe("/");
	expect(url.search).toBe("");
	expect(new URLSearchParams(url.hash.slice(1)).get("mdxserve")).toBe(id);
});

describe("parseScannedCode", () => {
	it("reads back a pairing link and an address code", async () => {
		const { parseScannedCode, buildAddressUrl } = await import("../pairing");
		const pairCode = "Abcdefghijklmnopqrstuv";
		expect(parseScannedCode(buildPairUrl("https://box.tail1.ts.net", pairCode))).toEqual({
			kind: "pair",
			origin: "https://box.tail1.ts.net",
			code: pairCode,
		});
		const id = "7f0c2c1e-9d3b-4c1a-8e52-0b6f6f1d2a90";
		expect(
			parseScannedCode(buildAddressUrl({ origin: "http://192.168.1.2:4040", serverId: id })),
		).toEqual({
			kind: "address",
			origin: "http://192.168.1.2:4040",
			serverId: id,
		});
		expect(parseScannedCode("https://box.tail1.ts.net/notes/")).toEqual({
			kind: "address",
			origin: "https://box.tail1.ts.net",
			serverId: undefined,
		});
	});

	it("refuses anything else", async () => {
		const { parseScannedCode } = await import("../pairing");
		for (const text of [
			"javascript:alert(1)",
			"mdxserve://pair?code=Abcdefghijklmnopqrstuv",
			"https://me:pw@box.ts.net/pair?code=Abcdefghijklmnopqrstuv",
			"https://box.ts.net/pair?code=short",
			`https://box.ts.net/pair?auth_token=${"a".repeat(120)}&refresh_token=${"r".repeat(120)}`,
			"https://box.ts.net/#mdxserve=not-an-id",
			`https://box.ts.net/${"a".repeat(2000)}`,
			"just text",
		]) {
			expect(parseScannedCode(text).kind, text).toBe("error");
		}
	});
});
