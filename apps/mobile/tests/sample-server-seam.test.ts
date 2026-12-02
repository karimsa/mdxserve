import { describe, expect, it, jest } from "@jest/globals";
import { QueryClient } from "@tanstack/react-query";
import { buildAppPairUrl, parseAppLink, parseScannedCode } from "@mdxserve/shared/pairing";
import { serverInfoSchema } from "@mdxserve/shared/server-info";
import {
	refuseSampleAddress,
	SAMPLE_ADDRESS_REFUSED,
	SAMPLE_ID_REFUSED,
	SAMPLE_ORIGIN,
	SAMPLE_SERVER_ID,
} from "../src/sample-server/identity";
import { checkCandidate } from "../src/servers/candidate";
import { normaliseOrigin } from "../src/servers/origin";
import { createProbe } from "../src/servers/probe";
import { liveUpdatesFor } from "../src/servers/live-update";
import type { SavedServer } from "../src/servers/store";
import { apiClientFor } from "../src/servers/transport";

const SAMPLE: SavedServer = {
	id: SAMPLE_SERVER_ID,
	name: "Sample server",
	version: "0.6.0",
	permissions: "restricted",
	treeSchemaVersion: 1,
	auth: "none",
	addedAt: "2026-11-29T17:02:11.000Z",
	addresses: [{ url: SAMPLE_ORIGIN, source: "sample" }],
};

function codeOf(error: unknown) {
	return (error as { data?: { code?: string; httpStatus?: number } }).data;
}

describe("the sample server's client", () => {
	it("answers getServerInfo with what the probe accepts (S12)", async () => {
		const probe = createProbe(apiClientFor);
		const result = await probe(SAMPLE_ORIGIN);
		expect(result).toMatchObject({
			kind: "ok",
			info: {
				id: SAMPLE_SERVER_ID,
				name: "Sample server",
				auth: "none",
				tailnetUrls: [],
				cellAnchors: 1,
				treeSchemaVersion: 1,
			},
		});
		if (result.kind === "ok") expect(serverInfoSchema.parse(result.info)).toEqual(result.info);
	});

	it("answers a procedure it does not serve with NOT_FOUND (S3)", async () => {
		const error = await apiClientFor(SAMPLE_ORIGIN)
			.getDocTree.query({})
			.catch((caught: unknown) => caught);
		expect(codeOf(error)).toMatchObject({ code: "NOT_FOUND", httpStatus: 404 });
	});

	it("refuses a bad input with BAD_REQUEST, as the server does", async () => {
		const error = await apiClientFor(SAMPLE_ORIGIN)
			.getDocument.query({ path: "" })
			.catch((caught: unknown) => caught);
		expect(codeOf(error)).toMatchObject({ code: "BAD_REQUEST", httpStatus: 400 });
	});

	it("lists its roots and finds a folder with or without a trailing slash", async () => {
		const client = apiClientFor(SAMPLE_ORIGIN);
		// Examples first; a development build (as jest is) has Developer checks after it.
		const { roots } = await client.listRoots.query();
		expect(roots[0]).toEqual({ name: "Examples", dir: "/sample/Examples" });
		const plain = await client.getFolderListing.query({ path: "/sample/Examples" });
		const slashed = await client.getFolderListing.query({ path: "/sample/Examples/" });
		expect(slashed).toEqual(plain);
		expect(plain.entries.map((entry) => entry.name)).toContain("00-start-here.md");
	});

	it("gives the source of a task box's owner, and NOT_FOUND for any other node", async () => {
		const client = apiClientFor(SAMPLE_ORIGIN);
		const path = "/sample/Examples/00-start-here.md";
		const { version } = await client.getDocument.query({ path });
		const source = await client.getNodeSource.query({ path, id: "try-these" });
		expect(source).toEqual({ markdown: expect.stringContaining("- [ ] Tick this box"), version });
		const error = await client.getNodeSource
			.query({ path, id: "read-your-own-documents" })
			.catch((caught: unknown) => caught);
		expect(codeOf(error)).toMatchObject({ code: "NOT_FOUND" });
	});

	it("searches with the server's ranking, at the section of the hit", async () => {
		const { results } = await apiClientFor(SAMPLE_ORIGIN).searchDocs.query({ query: "tick" });
		const start = results.find((result) => result.path === "/sample/Examples/00-start-here.md");
		expect(start).toMatchObject({ label: "Examples/00-start-here.md", targetId: "try-these" });
		const all = await apiClientFor(SAMPLE_ORIGIN).searchDocs.query({ query: "" });
		expect(all.results.length).toBeGreaterThan(5);
	});

	it("is one client for the life of the app; a real server gets an HTTP client", () => {
		expect(apiClientFor(SAMPLE_ORIGIN)).toBe(apiClientFor(SAMPLE_ORIGIN));
		expect(apiClientFor("https://box.ts.net")).not.toBe(apiClientFor(SAMPLE_ORIGIN));
	});
});

describe("the sample server's live updates", () => {
	it("open no socket (S9)", () => {
		expect(liveUpdatesFor(SAMPLE, SAMPLE_ORIGIN, new QueryClient())).toBeNull();
	});
});

describe("the sample server's data", () => {
	it("is not read until the sample is asked something (S25)", () => {
		jest.isolateModules(() => {
			const load = jest.fn();
			jest.doMock("../src/sample-server/data", () => ({ loadSampleData: load }));
			const transport = jest.requireActual<typeof import("../src/servers/transport")>(
				"../src/servers/transport",
			);
			transport.apiClientFor("https://box.ts.net");
			transport.apiClientFor(SAMPLE_ORIGIN);
			expect(transport.liveUpdateAllowed(SAMPLE_ORIGIN)).toBe(false);
			expect(load).not.toHaveBeenCalled();
		});
	});
});

describe("the sample server's id and address belong to the app", () => {
	it("refuses a found server that claims the sample's id (S7)", async () => {
		const check = await checkCandidate(
			{ origins: [{ url: "https://box.ts.net", source: "manual" }], expectedId: undefined },
			async () => ({
				kind: "ok",
				info: {
					id: SAMPLE_SERVER_ID,
					name: "Sample server",
					version: "0.6.0",
					permissions: "full",
					mermaidVersion: "10.9.8",
					treeSchemaVersion: 1,
					tailnetUrls: [],
				},
			}),
		);
		expect(check).toEqual({
			kind: "unreachable",
			causes: [{ origin: "https://box.ts.net", cause: SAMPLE_ID_REFUSED, answered: true }],
		});
	});

	it.each([
		"sample.mdxserve.invalid",
		"https://sample.mdxserve.invalid",
		"http://SAMPLE.mdxserve.invalid:4040/docs",
	])("refuses the typed address %s (S8)", (typed) => {
		expect(normaliseOrigin(typed)).toEqual({ kind: "error", message: SAMPLE_ADDRESS_REFUSED });
	});

	it("still takes another .invalid name or a real address", () => {
		expect(normaliseOrigin("box.ts.net")).toEqual({ kind: "ok", origin: "https://box.ts.net" });
		expect(normaliseOrigin("other.mdxserve.invalid").kind).toBe("ok");
	});

	it("refuses a scanned code or an opened link to the sample's address (S8)", () => {
		const refused = { kind: "error", message: SAMPLE_ADDRESS_REFUSED };
		expect(refuseSampleAddress(parseScannedCode(`${SAMPLE_ORIGIN}/`))).toEqual(refused);
		expect(
			refuseSampleAddress(parseScannedCode(`${SAMPLE_ORIGIN}/pair?code=abcdefghijklmnopqrstuv`)),
		).toEqual(refused);
		const link = buildAppPairUrl(SAMPLE_ORIGIN, "abcdefghijklmnopqrstuv");
		expect(parseAppLink(link).kind).toBe("pair");
		expect(refuseSampleAddress(parseAppLink(link))).toEqual(refused);
		const other = parseScannedCode("https://box.ts.net/");
		expect(refuseSampleAddress(other)).toBe(other);
	});
});
