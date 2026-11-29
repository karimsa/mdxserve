import { describe, expect, it } from "@jest/globals";
import * as fc from "fast-check";
import type { ServerInfo } from "@mdxserve/shared/server-info";
import type { CandidateCheck } from "../src/servers/candidate";
import {
	candidateFromAdvert,
	foundRows,
	stableChecks,
	type FoundCandidate,
} from "../src/discovery/found";

/** Six servers on the network; two share a name, and names differ only in case. */
const SERVERS = [
	["5b0c7a4e-2f1d-4c8b-9a3e-6d2f1b0c7a40", "studio"],
	["5b0c7a4e-2f1d-4c8b-9a3e-6d2f1b0c7a41", "Box"],
	["5b0c7a4e-2f1d-4c8b-9a3e-6d2f1b0c7a42", "box"],
	["5b0c7a4e-2f1d-4c8b-9a3e-6d2f1b0c7a43", "Ärger"],
	["5b0c7a4e-2f1d-4c8b-9a3e-6d2f1b0c7a44", "mini"],
	["5b0c7a4e-2f1d-4c8b-9a3e-6d2f1b0c7a45", "mini"],
] as const;

const CANDIDATES = SERVERS.map(
	([id, name]) =>
		candidateFromAdvert({
			name,
			txt: { v: "1", id, lan: `http://mdxserve-${id.slice(0, 8)}.local:4040` },
		}) as FoundCandidate,
);

function info(id: string, name: string): ServerInfo {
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

type Outcome = "confirmed" | "unreachable";

function checkFor(index: number, outcome: Outcome): CandidateCheck {
	const candidate = CANDIDATES[index] as FoundCandidate;
	const [id, name] = SERVERS[index] as readonly [string, string];
	return outcome === "confirmed"
		? { kind: "confirmed", info: info(id, name), answered: candidate.origins.slice(0, 1) }
		: { kind: "unreachable", causes: [] };
}

function order(indexes: readonly number[], outcomes: readonly Outcome[]): string[] {
	const candidates = indexes.map((index) => CANDIDATES[index] as FoundCandidate);
	const checks = new Map(
		indexes.map((index) => [
			(CANDIDATES[index] as FoundCandidate).key,
			checkFor(index, outcomes[index] ?? "confirmed"),
		]),
	);
	return foundRows(candidates, checks, new Set()).network.map((row) => row.key);
}

describe("the order of found servers", () => {
	it("depends only on which servers there are, never on the order they arrived in or their checks' outcomes", () => {
		const all = SERVERS.map((_, index) => index);
		const expected = order(
			all,
			all.map(() => "confirmed"),
		);
		fc.assert(
			fc.property(
				fc.shuffledSubarray(all, { minLength: all.length, maxLength: all.length }),
				fc.array(fc.constantFrom<Outcome>("confirmed", "unreachable"), {
					minLength: all.length,
					maxLength: all.length,
				}),
				(arrival, outcomes) => {
					expect(order(arrival, outcomes)).toEqual(expected);
				},
			),
		);
	});

	it("is by name, ignoring case and accents, then by server id, so two servers with one name never swap", () => {
		const rows = foundRows(
			CANDIDATES,
			new Map(CANDIDATES.map((candidate, index) => [candidate.key, checkFor(index, "confirmed")])),
			new Set(),
		).network;
		expect(rows.map((row) => row.name)).toEqual(["Ärger", "Box", "box", "mini", "mini", "studio"]);
		expect(rows[3]?.key < (rows[4]?.key ?? "")).toBe(true);
	});

	it("keeps a row where it is when its check completes", () => {
		const first = order(
			[0, 1, 4],
			["unreachable", "confirmed", "confirmed", "confirmed", "unreachable"],
		);
		const later = order(
			[0, 1, 4],
			["confirmed", "confirmed", "confirmed", "confirmed", "confirmed"],
		);
		expect(later).toEqual(first);
	});
});

describe("a confirmed server whose next check fails", () => {
	it("stays listed as it was, marked stale, until a check says otherwise", () => {
		const candidate = CANDIDATES[0] as FoundCandidate;
		const confirmed = checkFor(0, "confirmed") as Extract<CandidateCheck, { kind: "confirmed" }>;
		const first = stableChecks([candidate], new Map([[candidate.key, confirmed]]), new Map());
		expect(first.stale.size).toBe(0);
		const failed = stableChecks(
			[candidate],
			new Map([[candidate.key, { kind: "unreachable", causes: [] }]]),
			first.remembered,
		);
		expect(failed.checks.get(candidate.key)).toEqual(confirmed);
		expect([...failed.stale]).toEqual([candidate.key]);
		const row = foundRows([candidate], failed.checks, new Set(), failed.stale).network[0];
		expect(row).toMatchObject({ name: "studio", stale: true, status: { kind: "addable" } });
	});
});

describe("a confirmed server whose next check gets an answer", () => {
	it("is dropped when every address answers that it is not mdxserve, a successful no", () => {
		const candidate = CANDIDATES[0] as FoundCandidate;
		const confirmed = checkFor(0, "confirmed") as Extract<CandidateCheck, { kind: "confirmed" }>;
		const first = stableChecks([candidate], new Map([[candidate.key, confirmed]]), new Map());
		const answeredNo: CandidateCheck = {
			kind: "unreachable",
			causes: [{ origin: "x", cause: "it answered with HTTP 404", answered: true }],
		};
		const next = stableChecks(
			[candidate],
			new Map([[candidate.key, answeredNo]]),
			first.remembered,
		);
		expect(next.checks.get(candidate.key)).toEqual(answeredNo);
		expect(next.stale.size).toBe(0);
		expect(foundRows([candidate], next.checks, new Set(), next.stale).network[0]?.status.kind).toBe(
			"unreachable",
		);
	});
});
