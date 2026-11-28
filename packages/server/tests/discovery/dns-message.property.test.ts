import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import {
	RECORD_TYPE,
	decodeMessage,
	encodeMessage,
	type DnsMessage,
	type DnsRecord,
} from "../../src/discovery/dns-message.js";

const label = fc
	.string({ minLength: 1, maxLength: 20 })
	.filter((text) => Buffer.byteLength(text) <= 63);
const name = fc.array(label, { minLength: 1, maxLength: 4 });
const ipv4 = fc
	.tuple(fc.nat(255), fc.nat(255), fc.nat(255), fc.nat(255))
	.map((parts) => parts.join("."));

const record: fc.Arbitrary<DnsRecord> = fc
	.record({
		name,
		ttl: fc.nat(0xffffffff),
		cacheFlush: fc.boolean(),
	})
	.chain((base) =>
		fc.oneof(
			ipv4.map((address) => ({
				...base,
				type: RECORD_TYPE.A,
				data: { kind: "a" as const, address },
			})),
			name.map((target) => ({
				...base,
				type: RECORD_TYPE.PTR,
				data: { kind: "ptr" as const, target },
			})),
			fc
				.array(fc.string({ minLength: 1, maxLength: 40 }), { minLength: 1, maxLength: 4 })
				.map((entries) => ({
					...base,
					type: RECORD_TYPE.TXT,
					data: { kind: "txt" as const, entries },
				})),
			fc
				.record({
					priority: fc.nat(65535),
					weight: fc.nat(65535),
					port: fc.nat(65535),
					target: name,
				})
				.map((srv) => ({ ...base, type: RECORD_TYPE.SRV, data: { kind: "srv" as const, ...srv } })),
		),
	);

const message: fc.Arbitrary<DnsMessage> = fc.record({
	id: fc.nat(65535),
	response: fc.boolean(),
	questions: fc.array(
		fc.record({ name, type: fc.constantFrom(1, 12, 16, 33, 255), unicastResponse: fc.boolean() }),
		{ maxLength: 4 },
	),
	answers: fc.array(record, { maxLength: 4 }),
	authorities: fc.array(record, { maxLength: 3 }),
	additionals: fc.array(record, { maxLength: 3 }),
});

describe("DNS message properties", () => {
	it("decoding an encoded message gives it back", () => {
		fc.assert(
			fc.property(message, (original) => {
				expect(decodeMessage(encodeMessage(original))).toEqual(original);
			}),
		);
	});

	it("decoding any bytes never throws", () => {
		fc.assert(
			fc.property(fc.uint8Array({ maxLength: 600 }), (bytes) => {
				expect(() => decodeMessage(Buffer.from(bytes))).not.toThrow();
			}),
			{ numRuns: 2000 },
		);
	});

	it("decoding a damaged encoded message never throws", () => {
		fc.assert(
			fc.property(message, fc.nat(), fc.nat(255), (original, position, value) => {
				const bytes = encodeMessage(original);
				if (bytes.length > 0) bytes[position % bytes.length] = value;
				expect(() => decodeMessage(bytes)).not.toThrow();
			}),
		);
	});
});
