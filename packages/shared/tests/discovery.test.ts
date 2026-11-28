import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { ADVERT_VERSION, BONJOUR_TYPE, advertHostname, advertTxtSchema } from "../discovery.js";

const ID = "7f0c2c1e-9d3b-4c1a-8e52-0b6f6f1d2a90";

describe("advertTxtSchema", () => {
	it("accepts a record with the id and either address", () => {
		expect(BONJOUR_TYPE).toBe("_mdxserve._tcp");
		const record = {
			v: ADVERT_VERSION,
			id: ID,
			lan: "http://mdxserve-7f0c2c1e.local:4040",
			ts: "https://box.tail1234.ts.net",
		};
		expect(advertTxtSchema.parse(record)).toEqual(record);
	});

	it("refuses another format version, a bad id and an address that is not a URL", () => {
		expect(advertTxtSchema.safeParse({ v: "2", id: ID }).success).toBe(false);
		expect(advertTxtSchema.safeParse({ v: "1", id: "box" }).success).toBe(false);
		expect(advertTxtSchema.safeParse({ v: "1", id: ID, lan: "not a url" }).success).toBe(false);
		expect(
			advertTxtSchema.safeParse({ v: "1", id: ID, ts: `https://${"a".repeat(200)}.ts.net` })
				.success,
		).toBe(false);
	});
});

describe("advertHostname", () => {
	it("is mdxserve- and the id's first eight hex digits", () => {
		expect(advertHostname(ID)).toBe("mdxserve-7f0c2c1e");
		expect(advertHostname(ID.toUpperCase())).toBe("mdxserve-7f0c2c1e");
	});

	it("is always one short DNS label", () => {
		fc.assert(
			fc.property(fc.uuid(), (id) => {
				expect(advertHostname(id)).toMatch(/^mdxserve-[0-9a-f]{8}$/);
			}),
		);
	});
});
