import { describe, expect, it } from "@jest/globals";
import { array, assert, constantFrom, property } from "fast-check";
import type { ServerInfo } from "@mdxserve/shared/server-info";
import type { CandidateCheck } from "../src/servers/candidate";
import {
	candidateFromAdvert,
	candidatesFromDevices,
	foundRows,
	recheckAfter,
	stableChecks,
	type FoundCandidate,
} from "../src/discovery/found";

const ID = "5b0c7a4e-2f1d-4c8b-9a3e-6d2f1b0c7a4e";
const TAILNET = "https://karims-macbook-air.tail1.ts.net:4040";

const info: ServerInfo = {
	id: ID,
	name: "Karims-MacBook-Air",
	version: "0.7.0",
	permissions: "full",
	mermaidVersion: "10.9.8",
	treeSchemaVersion: 1,
	tailnetUrls: [TAILNET],
};

// A loopback server behind tailscale serve: its advert carries only the tailnet URL, and the
// Tailscale API lists the same machine, so both sources ask the same origin.
const fromAdvert = candidateFromAdvert({
	name: "Karims-MacBook-Air",
	txt: { v: "1", id: ID, ts: TAILNET },
}) as FoundCandidate;
const [fromTailnet] = candidatesFromDevices(
	[
		{
			name: "karims-macbook-air.tail1.ts.net",
			hostname: "Karims-MacBook-Air",
			os: "macOS",
			connectedToControl: true,
		},
	],
	new Date(),
) as [FoundCandidate];

function confirmed(candidate: FoundCandidate): CandidateCheck {
	return { kind: "confirmed", info, answered: candidate.origins };
}

type Outcome = "confirmed" | "unreachable" | "checking";

function check(candidate: FoundCandidate, outcome: Outcome): CandidateCheck | undefined {
	if (outcome === "checking") return undefined;
	return outcome === "confirmed" ? confirmed(candidate) : { kind: "unreachable", causes: [] };
}

describe("one server found by both sources", () => {
	it("is a row in each section, however the two sources' checks interleave (the flipping on the Duo)", () => {
		assert(
			property(
				array(constantFrom<Outcome>("confirmed", "unreachable", "checking"), {
					minLength: 1,
					maxLength: 12,
				}),
				array(constantFrom<Outcome>("confirmed", "unreachable", "checking"), {
					minLength: 1,
					maxLength: 12,
				}),
				(networkRuns, tailnetRuns) => {
					// Both sources confirmed the server once; then each re-checks on its own schedule.
					let remembered = new Map();
					const first = stableChecks(
						[fromAdvert, fromTailnet],
						new Map([
							[fromAdvert.key, confirmed(fromAdvert)],
							[fromTailnet.key, confirmed(fromTailnet)],
						]),
						remembered,
					);
					remembered = first.remembered;
					const steps = Math.max(networkRuns.length, tailnetRuns.length);
					for (let step = 0; step < steps; step += 1) {
						const latest = new Map<string, CandidateCheck>();
						const network = check(fromAdvert, networkRuns[step % networkRuns.length] ?? "checking");
						const tailnet = check(
							fromTailnet,
							tailnetRuns[step % tailnetRuns.length] ?? "checking",
						);
						if (network) latest.set(fromAdvert.key, network);
						if (tailnet) latest.set(fromTailnet.key, tailnet);
						const stable = stableChecks([fromAdvert, fromTailnet], latest, remembered);
						remembered = stable.remembered;
						const rows = foundRows([fromAdvert, fromTailnet], stable.checks, new Set());
						expect(rows.network.map((row) => [row.name, row.status.kind])).toEqual([
							["Karims-MacBook-Air", "addable"],
						]);
						expect(rows.tailnet.map((row) => [row.name, row.status.kind])).toEqual([
							["Karims-MacBook-Air", "addable"],
						]);
					}
				},
			),
		);
	});

	it("says Added in both sections once it is saved", () => {
		const checks = new Map([
			[fromAdvert.key, confirmed(fromAdvert)],
			[fromTailnet.key, confirmed(fromTailnet)],
		]);
		const rows = foundRows([fromAdvert, fromTailnet], checks, new Set([ID]));
		expect([...rows.network, ...rows.tailnet].map((row) => row.status.kind)).toEqual([
			"added",
			"added",
		]);
	});

	it("drops a remembered confirmation once the address answers as another server", () => {
		const first = stableChecks(
			[fromAdvert],
			new Map([[fromAdvert.key, confirmed(fromAdvert)]]),
			new Map(),
		);
		const different: CandidateCheck = { kind: "different", origins: [TAILNET] };
		const next = stableChecks(
			[fromAdvert],
			new Map([[fromAdvert.key, different]]),
			first.remembered,
		);
		expect(next.checks.get(fromAdvert.key)).toEqual(different);
		expect(next.remembered.size).toBe(0);
		expect(foundRows([fromAdvert], next.checks, new Set()).network[0]?.status).toEqual({
			kind: "different",
		});
	});

	it("forgets a remembered result once its source no longer lists the server", () => {
		const first = stableChecks(
			[fromAdvert],
			new Map([[fromAdvert.key, confirmed(fromAdvert)]]),
			new Map(),
		);
		const gone = stableChecks([], new Map(), first.remembered);
		expect(gone.remembered.size).toBe(0);
		const back = stableChecks([fromAdvert], new Map(), gone.remembered);
		expect(back.checks.size).toBe(0);
	});
});

describe("recheckAfter", () => {
	it("asks a server that did not answer again while the screen is open, and leaves a confirmed one", () => {
		expect(recheckAfter(undefined)).toBe(false);
		expect(recheckAfter({ kind: "unreachable", causes: [] })).toBe(30_000);
		expect(recheckAfter({ kind: "different", origins: [] })).toBe(30_000);
		expect(recheckAfter(confirmed(fromAdvert))).toBe(false);
	});
});
