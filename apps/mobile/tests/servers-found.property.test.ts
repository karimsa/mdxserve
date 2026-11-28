import { describe, expect, it } from "@jest/globals";
import {
	array,
	assert,
	boolean,
	constantFrom,
	dictionary,
	oneof,
	property,
	record,
	string,
	uuid,
	webUrl,
} from "fast-check";
import type { CandidateCheck } from "../src/servers/candidate";
import { candidatesFromAdverts, foundRows, type FoundCandidate } from "../src/discovery/found";

const url = oneof(
	webUrl(),
	constantFrom(
		"http://box.local:4040",
		"http://192.168.1.10:4040",
		"https://box.tail1.ts.net",
		"javascript:alert(1)",
		"http://8.8.8.8",
	),
);
const txt = oneof(
	record({ v: constantFrom("1", "2"), id: uuid(), lan: url, ts: url }, { requiredKeys: ["v"] }),
	dictionary(string(), string()),
);
const service = record({ name: string({ maxLength: 20 }), txt });

function allowed(origin: { url: string; source: string }): boolean {
	const parsed = new URL(origin.url);
	if (origin.source === "bonjour-tailnet")
		return parsed.protocol === "https:" && parsed.hostname.endsWith(".ts.net");
	if (origin.source !== "bonjour-lan" || parsed.protocol !== "http:") return false;
	return (
		parsed.hostname.endsWith(".local") ||
		/^(10|192\.168|172\.(1[6-9]|2\d|3[01])|169\.254)\./.test(parsed.hostname)
	);
}

describe("found server properties", () => {
	it("no origin outside the two advert shapes survives an advert (threat 4)", () => {
		assert(
			property(array(service, { maxLength: 6 }), (services) => {
				for (const candidate of candidatesFromAdverts(services)) {
					expect(candidate.origins.length).toBeGreaterThan(0);
					expect(candidate.origins.every(allowed)).toBe(true);
					expect(candidate.expectedId).toBeDefined();
				}
			}),
		);
	});

	it("a row offers Add only for a confirmed check whose id is not saved, and each server is one row", () => {
		assert(
			property(
				array(service, { maxLength: 6 }),
				array(boolean(), { maxLength: 6 }),
				array(constantFrom("confirmed", "different", "unreachable", "pending"), { maxLength: 6 }),
				(services, saved, kinds) => {
					const candidates: FoundCandidate[] = candidatesFromAdverts(services);
					const savedIds = new Set(
						candidates
							.filter((_, index) => saved[index] === true)
							.map((candidate) => candidate.expectedId ?? ""),
					);
					const checks = new Map<string, CandidateCheck>();
					candidates.forEach((candidate, index) => {
						const kind = kinds[index] ?? "pending";
						if (kind === "confirmed") {
							checks.set(candidate.key, {
								kind,
								info: {
									id: candidate.expectedId ?? "",
									name: "box",
									version: "1",
									permissions: "full",
									mermaidVersion: "1",
									treeSchemaVersion: 1,
									tailnetUrls: [],
								},
								answered: candidate.origins.slice(0, 1),
							});
						} else if (kind === "different") checks.set(candidate.key, { kind, origins: [] });
						else if (kind === "unreachable") checks.set(candidate.key, { kind, causes: [] });
					});
					const rows = foundRows(candidates, checks, savedIds);
					const all = [...rows.network, ...rows.tailnet];
					expect(new Set(all.map((row) => row.key)).size).toBe(all.length);
					for (const row of all) {
						if (row.status.kind === "addable") {
							expect(row.status.check.kind).toBe("confirmed");
							expect(savedIds.has(row.status.check.info.id)).toBe(false);
						}
					}
				},
			),
		);
	});
});
