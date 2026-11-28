import { describe, expect, it } from "vitest";
import { RECORD_TYPE, type DnsMessage, type DnsRecord } from "../../src/discovery/dns-message.js";
import {
	advertRecords,
	announcement,
	answerQuery,
	goodbye,
	isConflict,
	isLegacyQuery,
	legacyReply,
	losesProbeTiebreak,
	onInterface,
	probe,
	renamedInstance,
} from "../../src/discovery/responder.js";
import { advert, ID } from "./fixtures.js";

const records = advertRecords(advert(), "box");

function query(name: string[], type: number, answers: DnsRecord[] = []): DnsMessage {
	return {
		id: 42,
		response: false,
		questions: [{ name, type, unicastResponse: false }],
		answers,
		authorities: [],
		additionals: [],
	};
}

describe("advertRecords", () => {
	it("names the instance under the service type and points the SRV at the .local host", () => {
		expect(records.pointer.data).toEqual({
			kind: "ptr",
			target: ["box", "_mdxserve", "_tcp", "local"],
		});
		expect(records.service.data).toEqual({
			kind: "srv",
			priority: 0,
			weight: 0,
			port: 4040,
			target: ["mdxserve-7f0c2c1e", "local"],
		});
		expect(records.text.data).toEqual({
			kind: "txt",
			entries: ["v=1", `id=${ID}`, "lan=http://mdxserve-7f0c2c1e.local:4040"],
		});
		expect(records.hosts.map((record) => record.data)).toEqual([
			{ kind: "a", address: "192.168.1.10" },
		]);
	});
});

describe("answerQuery", () => {
	it("answers a browse with the PTR and gives SRV, TXT and A as additionals", () => {
		const answer = answerQuery(query(["_MDXSERVE", "_tcp", "local"], RECORD_TYPE.PTR), records);
		expect(answer?.answers).toEqual([records.pointer]);
		expect(answer?.additionals).toEqual([records.service, records.text, ...records.hosts]);
	});

	it("answers service type enumeration", () => {
		const answer = answerQuery(
			query(["_services", "_dns-sd", "_udp", "local"], RECORD_TYPE.PTR),
			records,
		);
		expect(answer?.answers).toEqual([records.enumeration]);
	});

	it("answers an SRV question with the host's addresses as additionals", () => {
		const answer = answerQuery(
			query(["box", "_mdxserve", "_tcp", "local"], RECORD_TYPE.SRV),
			records,
		);
		expect(answer).toEqual({ answers: [records.service], additionals: records.hosts });
	});

	it("answers ANY for the instance with SRV and TXT", () => {
		const answer = answerQuery(
			query(["box", "_mdxserve", "_tcp", "local"], RECORD_TYPE.ANY),
			records,
		);
		expect(answer?.answers).toEqual([records.service, records.text]);
	});

	it("answers the host name with its A records", () => {
		const answer = answerQuery(query(["mdxserve-7f0c2c1e", "local"], RECORD_TYPE.A), records);
		expect(answer?.answers).toEqual(records.hosts);
	});

	it("ignores questions about other names, and responses", () => {
		expect(
			answerQuery(query(["_http", "_tcp", "local"], RECORD_TYPE.PTR), records),
		).toBeUndefined();
		expect(
			answerQuery(
				{ ...query(["_mdxserve", "_tcp", "local"], RECORD_TYPE.PTR), response: true },
				records,
			),
		).toBeUndefined();
	});

	it("leaves out a known answer the asker holds with at least half its TTL", () => {
		const fresh = query(["_mdxserve", "_tcp", "local"], RECORD_TYPE.PTR, [records.pointer]);
		expect(answerQuery(fresh, records)).toBeUndefined();
		const stale = query(["_mdxserve", "_tcp", "local"], RECORD_TYPE.PTR, [
			{ ...records.pointer, ttl: 10 },
		]);
		expect(answerQuery(stale, records)?.answers).toEqual([records.pointer]);
	});
});

describe("legacy queries", () => {
	it("are those not from port 5353, answered with their id and question and short TTLs", () => {
		expect(isLegacyQuery(5353)).toBe(false);
		expect(isLegacyQuery(53001)).toBe(true);
		const asked = query(["_mdxserve", "_tcp", "local"], RECORD_TYPE.PTR);
		const answer = answerQuery(asked, records);
		if (answer === undefined) throw new Error("expected an answer");
		const reply = legacyReply(asked, answer);
		expect(reply.id).toBe(42);
		expect(reply.questions).toEqual(asked.questions);
		expect(
			[...reply.answers, ...reply.additionals].every(
				(record) => record.ttl <= 10 && !record.cacheFlush,
			),
		).toBe(true);
	});
});

describe("announcement, goodbye and probe", () => {
	it("announce every record and say goodbye with TTL 0", () => {
		expect(announcement(records).answers).toHaveLength(5);
		expect(goodbye(records).answers.every((record) => record.ttl === 0)).toBe(true);
	});

	it("probe the instance and host names with the records in the authority section", () => {
		const message = probe(records);
		expect(message.questions.map((question) => question.name)).toEqual([
			["box", "_mdxserve", "_tcp", "local"],
			["mdxserve-7f0c2c1e", "local"],
		]);
		expect(message.authorities).toEqual([records.service, records.text, ...records.hosts]);
	});
});

describe("isConflict", () => {
	it("is a response claiming our instance name with other data", () => {
		const other = advertRecords(advert({ port: 5050 }), "box");
		expect(isConflict(announcement(other), records)).toBe(true);
	});

	it("is not our own records looped back, another instance, or a query", () => {
		expect(isConflict(announcement(records), records)).toBe(false);
		expect(
			isConflict(
				announcement(advertRecords(advert({ hostname: "mdxserve-11111111" }), "studio")),
				records,
			),
		).toBe(false);
		expect(isConflict(probe(advertRecords(advert({ port: 5050 }), "box")), records)).toBe(false);
	});
});

describe("losesProbeTiebreak", () => {
	it("loses to a simultaneous probe for the same name whose records sort later, and not to its own", () => {
		const ours = advertRecords(advert({ port: 4040 }), "box");
		const later = advertRecords(advert({ port: 5050 }), "box");
		expect(losesProbeTiebreak(probe(later), ours)).toBe(true);
		expect(losesProbeTiebreak(probe(ours), later)).toBe(false);
		expect(losesProbeTiebreak(probe(ours), ours)).toBe(false);
		expect(losesProbeTiebreak(probe(advertRecords(advert({ port: 5050 }), "studio")), ours)).toBe(
			false,
		);
		expect(losesProbeTiebreak(announcement(later), ours)).toBe(false);
	});

	it("never loses to its own probe as one interface sent it", () => {
		const two = advertRecords(advert({ addresses: ["10.0.0.5", "192.168.1.10"] }), "box");
		for (const address of ["10.0.0.5", "192.168.1.10"]) {
			const looped = onInterface(probe(two), two, address);
			if (looped === undefined) throw new Error("expected a probe");
			expect(losesProbeTiebreak(looped, two)).toBe(false);
		}
	});
});

describe("renamedInstance", () => {
	it("appends the attempt and stays one 63-byte label", () => {
		expect(renamedInstance("box", 2)).toBe("box (2)");
		const long = renamedInstance("é".repeat(40), 10);
		expect(Buffer.byteLength(long)).toBeLessThanOrEqual(63);
		expect(long.endsWith(" (10)")).toBe(true);
	});
});
