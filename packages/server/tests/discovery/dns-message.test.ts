import { describe, expect, it } from "vitest";
import {
	RECORD_TYPE,
	decodeMessage,
	encodeMessage,
	sameData,
	sameName,
	type DnsMessage,
} from "../../src/discovery/dns-message.js";

const message: DnsMessage = {
	id: 7,
	response: true,
	questions: [
		{ name: ["_mdxserve", "_tcp", "local"], type: RECORD_TYPE.PTR, unicastResponse: true },
	],
	answers: [
		{
			name: ["_mdxserve", "_tcp", "local"],
			type: RECORD_TYPE.PTR,
			ttl: 4500,
			cacheFlush: false,
			data: { kind: "ptr", target: ["my.box", "_mdxserve", "_tcp", "local"] },
		},
	],
	authorities: [],
	additionals: [
		{
			name: ["my.box", "_mdxserve", "_tcp", "local"],
			type: RECORD_TYPE.SRV,
			ttl: 120,
			cacheFlush: true,
			data: {
				kind: "srv",
				priority: 0,
				weight: 0,
				port: 4040,
				target: ["mdxserve-7f0c2c1e", "local"],
			},
		},
		{
			name: ["my.box", "_mdxserve", "_tcp", "local"],
			type: RECORD_TYPE.TXT,
			ttl: 4500,
			cacheFlush: true,
			data: { kind: "txt", entries: ["v=1", "id=x"] },
		},
		{
			name: ["mdxserve-7f0c2c1e", "local"],
			type: RECORD_TYPE.A,
			ttl: 120,
			cacheFlush: true,
			data: { kind: "a", address: "192.168.1.10" },
		},
	],
};

describe("encodeMessage and decodeMessage", () => {
	it("round-trip every record kind, keeping a dot inside a label", () => {
		expect(decodeMessage(encodeMessage(message))).toEqual(message);
	});

	it("follow a compression pointer", () => {
		// Header with one question, then "local" at offset 12 and a question naming it by pointer.
		const header = Buffer.from([0, 1, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0]);
		const first = Buffer.from([5, ...Buffer.from("local"), 0, 0, 1, 0, 1]);
		const second = Buffer.from([3, ...Buffer.from("box"), 0xc0, 12, 0, 1, 0, 1]);
		const decoded = decodeMessage(Buffer.concat([header, first, second]));
		expect(decoded?.questions.map((question) => question.name)).toEqual([
			["local"],
			["box", "local"],
		]);
	});

	it("refuse a pointer loop, a truncated packet and a label past the end", () => {
		const header = Buffer.from([0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0]);
		expect(
			decodeMessage(Buffer.concat([header, Buffer.from([0xc0, 12, 0, 1, 0, 1])])),
		).toBeUndefined();
		expect(decodeMessage(Buffer.from([0, 1, 0]))).toBeUndefined();
		expect(decodeMessage(Buffer.concat([header, Buffer.from([40, 1, 2])]))).toBeUndefined();
	});

	it("read at most 64 questions and records", () => {
		const question = { name: ["a", "local"], type: RECORD_TYPE.A, unicastResponse: false };
		const many = encodeMessage({
			id: 0,
			response: false,
			questions: Array.from({ length: 80 }, () => question),
			answers: [],
			authorities: [],
			additionals: [],
		});
		expect(decodeMessage(many)?.questions).toHaveLength(64);
	});

	it("refuse to encode a label longer than 63 bytes", () => {
		expect(() =>
			encodeMessage({
				...message,
				questions: [{ name: ["x".repeat(64)], type: 1, unicastResponse: false }],
			}),
		).toThrow(RangeError);
	});

	it("compare names without ASCII case and data by bytes", () => {
		expect(sameName(["Box", "LOCAL"], ["box", "local"])).toBe(true);
		expect(sameName(["box"], ["box", "local"])).toBe(false);
		expect(sameData({ kind: "a", address: "10.0.0.1" }, { kind: "a", address: "10.0.0.1" })).toBe(
			true,
		);
		expect(sameData({ kind: "a", address: "10.0.0.1" }, { kind: "a", address: "10.0.0.2" })).toBe(
			false,
		);
		expect(
			sameData({ kind: "ptr", target: ["�".repeat(30)] }, { kind: "ptr", target: ["x"] }),
		).toBe(false);
	});
});
