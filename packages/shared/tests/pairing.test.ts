import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { assert, property, stringMatching, constantFrom } from "fast-check";
import {
	buildAddressUrl,
	buildAppPairUrl,
	buildPairUrl,
	parseAppLink,
	parseScannedCode,
	readPairQuery,
} from "../pairing";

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

describe("parseScannedCode, read by the scanner and by Add by address", () => {
	const origin = fc
		.record({
			scheme: fc.constantFrom("http", "https"),
			host: fc.oneof(fc.domain(), fc.ipV4()),
			port: fc.option(fc.integer({ min: 1, max: 65_535 }), { nil: undefined }),
		})
		.map(
			({ scheme, host, port }) =>
				new URL(`${scheme}://${host}${port === undefined ? "" : `:${port}`}`).origin,
		);

	it("reads any pairing link back to its origin and code", () => {
		fc.assert(
			fc.property(origin, code, (base, value) => {
				expect(parseScannedCode(buildPairUrl(base, value))).toEqual({
					kind: "pair",
					origin: base,
					code: value,
				});
			}),
		);
	});

	it("never takes a URL whose path is not /pair, or anything that is not a URL, for a pairing link", () => {
		fc.assert(
			fc.property(
				fc.oneof(
					fc.webUrl({ withQueryParameters: true, withFragments: true }),
					fc.string(),
					code.map((value) => `pair?code=${value}`),
				),
				(text) => {
					fc.pre(!URL.canParse(text) || new URL(text).pathname !== "/pair");
					expect(parseScannedCode(text).kind).not.toBe("pair");
				},
			),
		);
	});

	it("takes a /pair link only with a complete code", () => {
		fc.assert(
			fc.property(origin, fc.string(), (base, value) => {
				const parsed = parseScannedCode(`${base}/pair?code=${encodeURIComponent(value)}`);
				expect(parsed.kind).toBe(/^[A-Za-z0-9_-]{22}$/.test(value) ? "pair" : "error");
			}),
		);
	});
});

describe("the app's pairing link (mdxserve://pair)", () => {
	const origin = fc
		.record({
			scheme: fc.constantFrom("http", "https"),
			host: fc.oneof(fc.domain(), fc.ipV4()),
			port: fc.option(fc.integer({ min: 1, max: 65_535 }), { nil: undefined }),
		})
		.map(
			({ scheme, host, port }) =>
				new URL(`${scheme}://${host}${port === undefined ? "" : `:${port}`}`).origin,
		);

	it("reads back the origin and code it was built from", () => {
		fc.assert(
			fc.property(origin, code, (base, value) => {
				const link = buildAppPairUrl(base, value);
				expect(link.startsWith("mdxserve://pair?")).toBe(true);
				expect(parseAppLink(link)).toEqual({ kind: "pair", origin: base, code: value });
			}),
		);
	});

	it("builds the link from an origin only, dropping any path, query or credentials", () => {
		const value = "Abcdefghijklmnopqrstuv";
		expect(buildAppPairUrl("https://box.tail1.ts.net:4040", value)).toBe(
			`mdxserve://pair?origin=https%3A%2F%2Fbox.tail1.ts.net%3A4040&code=${value}`,
		);
	});

	it.each([
		["another scheme", "https://pair?origin=https%3A%2F%2Fbox.ts.net&code=Abcdefghijklmnopqrstuv"],
		[
			"another action",
			"mdxserve://add?origin=https%3A%2F%2Fbox.ts.net&code=Abcdefghijklmnopqrstuv",
		],
		["a path", "mdxserve://pair/x?origin=https%3A%2F%2Fbox.ts.net&code=Abcdefghijklmnopqrstuv"],
		["no origin", "mdxserve://pair?code=Abcdefghijklmnopqrstuv"],
		["no code", "mdxserve://pair?origin=https%3A%2F%2Fbox.ts.net"],
		["a short code", "mdxserve://pair?origin=https%3A%2F%2Fbox.ts.net&code=short"],
		[
			"two codes",
			"mdxserve://pair?origin=https%3A%2F%2Fbox.ts.net&code=Abcdefghijklmnopqrstuv&code=Bbcdefghijklmnopqrstuv",
		],
		[
			"two origins",
			"mdxserve://pair?origin=https%3A%2F%2Fa.ts.net&origin=https%3A%2F%2Fb.ts.net&code=Abcdefghijklmnopqrstuv",
		],
		[
			"another parameter",
			"mdxserve://pair?origin=https%3A%2F%2Fbox.ts.net&code=Abcdefghijklmnopqrstuv&next=x",
		],
		["a fragment", "mdxserve://pair?origin=https%3A%2F%2Fbox.ts.net&code=Abcdefghijklmnopqrstuv#x"],
		[
			"credentials",
			"mdxserve://me@pair?origin=https%3A%2F%2Fbox.ts.net&code=Abcdefghijklmnopqrstuv",
		],
		[
			"a javascript origin",
			"mdxserve://pair?origin=javascript%3Aalert(1)&code=Abcdefghijklmnopqrstuv",
		],
		["a file origin", "mdxserve://pair?origin=file%3A%2F%2F%2Fetc&code=Abcdefghijklmnopqrstuv"],
		[
			"an origin with credentials",
			"mdxserve://pair?origin=https%3A%2F%2Fme%3Apw%40box.ts.net&code=Abcdefghijklmnopqrstuv",
		],
		[
			"an origin with a path",
			"mdxserve://pair?origin=https%3A%2F%2Fbox.ts.net%2Fx&code=Abcdefghijklmnopqrstuv",
		],
		[
			"too long",
			`mdxserve://pair?origin=https%3A%2F%2F${"a".repeat(1100)}.ts.net&code=Abcdefghijklmnopqrstuv`,
		],
		["not a URL", "pair me"],
	])("refuses %s", (_, text) => {
		expect(parseAppLink(text).kind).toBe("error");
	});

	it("takes nothing else for a pairing link", () => {
		fc.assert(
			fc.property(
				fc.oneof(fc.string(), fc.webUrl({ withQueryParameters: true, withFragments: true })),
				(text) => {
					expect(parseAppLink(text).kind).toBe("error");
				},
			),
		);
	});
});
