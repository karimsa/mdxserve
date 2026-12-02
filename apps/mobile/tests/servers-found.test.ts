import { describe, expect, it } from "@jest/globals";
import type { ServerInfo } from "@mdxserve/shared/server-info";
import type { CandidateCheck } from "../src/servers/candidate";
import {
	advertOrigin,
	candidateFromAdvert,
	candidatesFromAdverts,
	candidatesFromDevices,
	foundRows,
	type FoundCandidate,
} from "../src/discovery/found";

const ID = "5b0c7a4e-2f1d-4c8b-9a3e-6d2f1b0c7a4e";
const OTHER = "0d6f3b1a-8c2e-4f5d-a7b9-1e3c5a7b9d0f";
const NOW = new Date("2026-11-28T12:00:00Z");

function info(id: string, name = "box"): ServerInfo {
	return {
		id,
		name,
		version: "0.7.0",
		permissions: "full",
		mermaidVersion: "10.9.8",
		treeSchemaVersion: 1,
		tailnetUrls: [],
	};
}

const advert = {
	name: "box",
	txt: {
		v: "1",
		id: ID,
		lan: "http://mdxserve-5b0c7a4e.local:4040",
		ts: "https://box.tail1.ts.net:4040",
	},
};

function confirmed(candidate: FoundCandidate, id: string, name?: string): CandidateCheck {
	return { kind: "confirmed", info: info(id, name), answered: candidate.origins.slice(0, 1) };
}

describe("candidateFromAdvert", () => {
	it("takes the id and both origins, each with its source", () => {
		expect(candidateFromAdvert(advert)).toEqual({
			key: `id:${ID}`,
			via: "network",
			claimedName: "box",
			expectedId: ID,
			origins: [
				{ url: "http://mdxserve-5b0c7a4e.local:4040", source: "bonjour-lan" },
				{ url: "https://box.tail1.ts.net:4040", source: "bonjour-tailnet" },
			],
		});
	});

	it("ignores a record of another format version, without an id, or with no usable origin", () => {
		expect(candidateFromAdvert({ name: "x", txt: { ...advert.txt, v: "2" } })).toBeUndefined();
		expect(
			candidateFromAdvert({ name: "x", txt: { v: "1", lan: advert.txt.lan } }),
		).toBeUndefined();
		expect(
			candidateFromAdvert({
				name: "x",
				txt: { v: "1", id: ID, lan: "http://evil.example:4040", ts: "http://box.tail1.ts.net" },
			}),
		).toBeUndefined();
	});
});

describe("advertOrigin", () => {
	it.each([
		["http://mdxserve-5b0c7a4e.local:4040", "lan", "http://mdxserve-5b0c7a4e.local:4040"],
		["http://192.168.1.10:4040/path", "lan", "http://192.168.1.10:4040"],
		["http://10.0.0.5:4040", "lan", "http://10.0.0.5:4040"],
		["http://172.20.0.5:4040", "lan", "http://172.20.0.5:4040"],
		["https://mdxserve-5b0c7a4e.local:4040", "lan", undefined],
		["http://box.local:4040", "lan", undefined],
		["http://mdxserve-11111111.local:4040", "lan", undefined],
		["http://8.8.8.8:4040", "lan", undefined],
		["http://172.32.0.1:4040", "lan", undefined],
		["http://user:pw@box.local:4040", "lan", undefined],
		["https://box.tail1.ts.net", "ts", "https://box.tail1.ts.net"],
		["http://box.tail1.ts.net", "ts", undefined],
		["https://box.ts.net.evil.example", "ts", undefined],
	] as const)("%s as %s is %s", (url, kind, expected) => {
		expect(advertOrigin(url, kind, ID)).toBe(expected);
	});
});

describe("candidatesFromAdverts", () => {
	it("is one candidate per id, with the origins of every advert naming it", () => {
		const candidates = candidatesFromAdverts([
			{ name: "box", txt: { v: "1", id: ID, lan: advert.txt.lan } },
			{ name: "box", txt: { v: "1", id: ID, ts: advert.txt.ts } },
			{ name: "junk", txt: {} },
		]);
		expect(candidates).toHaveLength(1);
		expect(candidates[0]?.origins.map((origin) => origin.url)).toEqual([
			advert.txt.lan,
			advert.txt.ts,
		]);
	});
});

describe("candidatesFromDevices", () => {
	const device = {
		name: "pangolin.tailfe8c.ts.net",
		hostname: "pangolin",
		os: "macOS",
		connectedToControl: true,
	};

	it("asks each online computer at https://<MagicDNS name>:4040 only", () => {
		expect(candidatesFromDevices([device], NOW)).toEqual([
			{
				key: "tailnet:pangolin.tailfe8c.ts.net",
				via: "tailnet",
				claimedName: "pangolin",
				expectedId: undefined,
				origins: [{ url: "https://pangolin.tailfe8c.ts.net:4040", source: "tailnet-peer" }],
			},
		]);
	});

	it("leaves out phones, tablets, TVs, unauthorised and long-offline devices, and names that are not MagicDNS names", () => {
		const left = candidatesFromDevices(
			[
				{ ...device, name: "phone.tailfe8c.ts.net", os: "iOS" },
				{ ...device, name: "pixel.tailfe8c.ts.net", os: "android" },
				{ ...device, name: "tv.tailfe8c.ts.net", os: "tvOS" },
				{ ...device, name: "new.tailfe8c.ts.net", authorized: false },
				{
					...device,
					name: "old.tailfe8c.ts.net",
					connectedToControl: false,
					lastSeen: "2026-11-27T12:00:00Z",
				},
				{
					...device,
					name: "recent.tailfe8c.ts.net",
					connectedToControl: false,
					lastSeen: "2026-11-28T11:58:00Z",
				},
				{ ...device, name: "evil.example" },
				{ ...device, name: "https://x.ts.net/" },
			],
			NOW,
		);
		expect(left.map((candidate) => candidate.key)).toEqual(["tailnet:recent.tailfe8c.ts.net"]);
	});

	it("asks at most 64 machines, each once", () => {
		const many = Array.from({ length: 80 }, (_, index) => ({
			...device,
			name: `m${index % 70}.tailfe8c.ts.net.`,
		}));
		const candidates = candidatesFromDevices(many, NOW);
		expect(candidates).toHaveLength(64);
		expect(new Set(candidates.map((candidate) => candidate.key)).size).toBe(64);
	});
});

describe("foundRows", () => {
	const network = candidateFromAdvert(advert) as FoundCandidate;
	const [tailnetBox, tailnetOther] = candidatesFromDevices(
		[
			{ name: "box.tail1.ts.net", hostname: "box", os: "macOS", connectedToControl: true },
			{ name: "mini.tail1.ts.net", hostname: "mini", os: "linux", connectedToControl: true },
		],
		NOW,
	) as [FoundCandidate, FoundCandidate];

	it("shows nothing for a candidate still being checked", () => {
		expect(foundRows([network], new Map(), new Set())).toEqual({ network: [], tailnet: [] });
	});

	it("offers Add for a confirmed server, and says Added when its id is saved (I3)", () => {
		const checks = new Map([[network.key, confirmed(network, ID)]]);
		const [row] = foundRows([network], checks, new Set()).network;
		expect(row).toMatchObject({
			name: "box",
			host: "mdxserve-5b0c7a4e.local",
			permissions: "full",
			status: { kind: "addable" },
		});
		expect(foundRows([network], checks, new Set([ID])).network[0]?.status).toEqual({
			kind: "added",
		});
	});

	it.each([
		["jwt", true],
		["code", true],
		["open", false],
		["none", false],
		[undefined, false],
	])("offers Pair, not Add, only for a server that pairs with a code (auth %s)", (auth, pair) => {
		const check = confirmed(network, ID);
		if (check.kind !== "confirmed") throw new Error("expected a confirmed check");
		const checks = new Map([[network.key, { ...check, info: { ...check.info, auth } }]]);
		expect(foundRows([network], checks, new Set()).network[0]?.needsPairing).toBe(pair);
	});

	it("shows a server found both ways in each section, once per section", () => {
		const checks = new Map([
			[network.key, confirmed(network, ID)],
			[tailnetBox.key, confirmed(tailnetBox, ID)],
			[tailnetOther.key, confirmed(tailnetOther, OTHER, "mini")],
		]);
		const rows = foundRows([network, tailnetBox, tailnetOther], checks, new Set());
		expect(rows.network.map((row) => row.name)).toEqual(["box"]);
		expect(rows.tailnet.map((row) => row.name)).toEqual(["box", "mini"]);
	});

	it("shows each section's own result: unreachable on the network, addable on the tailnet", () => {
		const checks = new Map<string, CandidateCheck>([
			[network.key, { kind: "unreachable", causes: [] }],
			[tailnetBox.key, confirmed(tailnetBox, ID)],
		]);
		const rows = foundRows([network, tailnetBox], checks, new Set());
		expect(rows.network.map((row) => row.status.kind)).toEqual(["unreachable"]);
		expect(rows.tailnet.map((row) => [row.name, row.status.kind])).toEqual([["box", "addable"]]);
	});

	it("lists only confirmed servers on the tailnet, but says why for an advert that did not answer", () => {
		const checks = new Map<string, CandidateCheck>([
			[network.key, { kind: "unreachable", causes: [] }],
			[tailnetOther.key, { kind: "unreachable", causes: [] }],
		]);
		const rows = foundRows([network, tailnetOther], checks, new Set());
		expect(rows.tailnet).toEqual([]);
		expect(rows.network[0]?.status).toEqual({ kind: "unreachable", tailscale: false });
	});

	it("says Tailscale is needed for an advert with only a tailnet address, and never offers Add for another id", () => {
		const tsOnly = candidateFromAdvert({
			name: "box",
			txt: { v: "1", id: ID, ts: advert.txt.ts },
		}) as FoundCandidate;
		const unreachable = foundRows(
			[tsOnly],
			new Map([[tsOnly.key, { kind: "unreachable", causes: [] }]]),
			new Set(),
		);
		expect(unreachable.network[0]?.status).toEqual({ kind: "unreachable", tailscale: true });
		const different = foundRows(
			[network],
			new Map([[network.key, { kind: "different", origins: [] }]]),
			new Set(),
		);
		expect(different.network[0]?.status).toEqual({ kind: "different" });
	});
});
