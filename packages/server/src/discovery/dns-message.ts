/**
 * The DNS wire format (RFC 1035), as much of it as a publish-only multicast DNS responder
 * (RFC 6762) needs: it encodes answers and decodes what arrives on the local network. Decoding
 * never throws and is bounded: a packet from the LAN is untrusted input, so every length is
 * checked, a compressed name may jump at most `MAX_POINTER_JUMPS` times, and at most
 * `MAX_RECORDS` questions and records are read.
 */

export const RECORD_TYPE = { A: 1, PTR: 12, TXT: 16, AAAA: 28, SRV: 33, ANY: 255 } as const;

/** Class IN. The top bit is the unicast-response bit in a question, cache-flush in a record. */
const CLASS_IN = 1;
const TOP_BIT = 0x8000;
const RESPONSE_FLAGS = 0x8400; // QR and AA
const MAX_POINTER_JUMPS = 16;
const MAX_NAME_BYTES = 255;
const MAX_LABEL_BYTES = 63;
const MAX_RECORDS = 64;

/** A domain name as its labels, `["box", "_mdxserve", "_tcp", "local"]`. A label may hold dots. */
export type DnsName = readonly string[];

export interface DnsQuestion {
	name: DnsName;
	type: number;
	/** The QU bit: the asker would take a unicast answer. */
	unicastResponse: boolean;
}

export type RecordData =
	| { kind: "a"; address: string }
	| { kind: "ptr"; target: DnsName }
	| { kind: "txt"; entries: readonly string[] }
	| { kind: "srv"; priority: number; weight: number; port: number; target: DnsName }
	/** Any other type, kept as its bytes so two records can still be compared. */
	| { kind: "raw"; bytes: Uint8Array };

export interface DnsRecord {
	name: DnsName;
	type: number;
	ttl: number;
	/** Set on a unique record: a cache drops the other records of this name and type. */
	cacheFlush: boolean;
	data: RecordData;
}

export interface DnsMessage {
	id: number;
	response: boolean;
	questions: readonly DnsQuestion[];
	answers: readonly DnsRecord[];
	authorities: readonly DnsRecord[];
	additionals: readonly DnsRecord[];
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Names compare case-insensitively in ASCII (RFC 6762 section 16). */
export function sameName(left: DnsName, right: DnsName): boolean {
	return (
		left.length === right.length &&
		left.every((label, index) => label.toLowerCase() === right[index]?.toLowerCase())
	);
}

/** The order of two records' data as bytes, for the probe tie-break (RFC 6762 section 8.2). */
export function compareData(left: RecordData, right: RecordData): number {
	try {
		return Buffer.compare(encodeData(left), encodeData(right));
	} catch {
		return 0;
	}
}

/** Whether two records carry the same data (name and type are compared by the caller). */
export function sameData(left: RecordData, right: RecordData): boolean {
	try {
		return encodeData(left).equals(encodeData(right));
	} catch {
		// A decoded label can grow past 63 bytes when invalid UTF-8 became U+FFFD: not ours.
		return false;
	}
}

function encodeName(name: DnsName): Buffer {
	const parts: Buffer[] = [];
	for (const label of name) {
		const bytes = Buffer.from(encoder.encode(label));
		if (bytes.length === 0 || bytes.length > MAX_LABEL_BYTES) {
			throw new RangeError(`a DNS label must be 1 to ${MAX_LABEL_BYTES} bytes`);
		}
		parts.push(Buffer.from([bytes.length]), bytes);
	}
	parts.push(Buffer.from([0]));
	const encoded = Buffer.concat(parts);
	if (encoded.length > MAX_NAME_BYTES) throw new RangeError("a DNS name must be 255 bytes at most");
	return encoded;
}

function uint16(value: number): Buffer {
	const buffer = Buffer.alloc(2);
	buffer.writeUInt16BE(value);
	return buffer;
}

function encodeData(data: RecordData): Buffer {
	switch (data.kind) {
		case "a":
			return Buffer.from(data.address.split(".").map((part) => Number.parseInt(part, 10)));
		case "ptr":
			return encodeName(data.target);
		case "txt": {
			if (data.entries.length === 0) return Buffer.from([0]);
			return Buffer.concat(
				data.entries.map((entry) => {
					const bytes = Buffer.from(encoder.encode(entry));
					if (bytes.length > 255) throw new RangeError("a TXT string must be 255 bytes at most");
					return Buffer.concat([Buffer.from([bytes.length]), bytes]);
				}),
			);
		}
		case "srv":
			return Buffer.concat([
				uint16(data.priority),
				uint16(data.weight),
				uint16(data.port),
				encodeName(data.target),
			]);
		case "raw":
			return Buffer.from(data.bytes);
	}
}

function encodeRecord(record: DnsRecord): Buffer {
	const data = encodeData(record.data);
	const fixed = Buffer.alloc(10);
	fixed.writeUInt16BE(record.type, 0);
	fixed.writeUInt16BE(CLASS_IN | (record.cacheFlush ? TOP_BIT : 0), 2);
	fixed.writeUInt32BE(record.ttl, 4);
	fixed.writeUInt16BE(data.length, 8);
	return Buffer.concat([encodeName(record.name), fixed, data]);
}

/** The message as bytes, uncompressed. Throws a `RangeError` on a label or name that is too long. */
export function encodeMessage(message: DnsMessage): Buffer {
	const header = Buffer.alloc(12);
	header.writeUInt16BE(message.id, 0);
	header.writeUInt16BE(message.response ? RESPONSE_FLAGS : 0, 2);
	header.writeUInt16BE(message.questions.length, 4);
	header.writeUInt16BE(message.answers.length, 6);
	header.writeUInt16BE(message.authorities.length, 8);
	header.writeUInt16BE(message.additionals.length, 10);
	const questions = message.questions.map((question) =>
		Buffer.concat([
			encodeName(question.name),
			uint16(question.type),
			uint16(CLASS_IN | (question.unicastResponse ? TOP_BIT : 0)),
		]),
	);
	const records = [...message.answers, ...message.authorities, ...message.additionals].map(
		encodeRecord,
	);
	return Buffer.concat([header, ...questions, ...records]);
}

class Truncated extends Error {}

/** Reads a buffer from the front; every read past the end throws `Truncated`. */
class Reader {
	constructor(
		private readonly buffer: Buffer,
		public offset = 0,
	) {}

	need(bytes: number): void {
		if (this.offset + bytes > this.buffer.length) throw new Truncated();
	}

	u8(): number {
		this.need(1);
		const value = this.buffer.readUInt8(this.offset);
		this.offset += 1;
		return value;
	}

	u16(): number {
		this.need(2);
		const value = this.buffer.readUInt16BE(this.offset);
		this.offset += 2;
		return value;
	}

	u32(): number {
		this.need(4);
		const value = this.buffer.readUInt32BE(this.offset);
		this.offset += 4;
		return value;
	}

	bytes(length: number): Buffer {
		this.need(length);
		const value = this.buffer.subarray(this.offset, this.offset + length);
		this.offset += length;
		return value;
	}

	/** A name at the current offset, following compression pointers (RFC 1035 4.1.4). */
	name(): string[] {
		const labels: string[] = [];
		let cursor = this.offset;
		let jumps = 0;
		let total = 1;
		let resumeAt: number | undefined;
		for (;;) {
			if (cursor >= this.buffer.length) throw new Truncated();
			const length = this.buffer.readUInt8(cursor);
			if (length === 0) {
				cursor += 1;
				break;
			}
			if ((length & 0xc0) === 0xc0) {
				if (cursor + 1 >= this.buffer.length) throw new Truncated();
				jumps += 1;
				if (jumps > MAX_POINTER_JUMPS) throw new Truncated();
				resumeAt ??= cursor + 2;
				cursor = ((length & 0x3f) << 8) | this.buffer.readUInt8(cursor + 1);
				continue;
			}
			if (length > MAX_LABEL_BYTES) throw new Truncated();
			total += length + 1;
			if (total > MAX_NAME_BYTES || cursor + 1 + length > this.buffer.length) {
				throw new Truncated();
			}
			labels.push(decoder.decode(this.buffer.subarray(cursor + 1, cursor + 1 + length)));
			cursor += 1 + length;
		}
		this.offset = resumeAt ?? cursor;
		return labels;
	}
}

function decodeData(reader: Reader, type: number, length: number): RecordData {
	const end = reader.offset + length;
	reader.need(length);
	const sub = (): RecordData => {
		if (type === RECORD_TYPE.A && length === 4) {
			return { kind: "a", address: [...reader.bytes(4)].join(".") };
		}
		if (type === RECORD_TYPE.PTR) return { kind: "ptr", target: reader.name() };
		if (type === RECORD_TYPE.SRV) {
			return {
				kind: "srv",
				priority: reader.u16(),
				weight: reader.u16(),
				port: reader.u16(),
				target: reader.name(),
			};
		}
		if (type === RECORD_TYPE.TXT) {
			const entries: string[] = [];
			while (reader.offset < end) {
				const size = reader.u8();
				if (reader.offset + size > end) throw new Truncated();
				if (size > 0) entries.push(decoder.decode(reader.bytes(size)));
			}
			return { kind: "txt", entries };
		}
		return { kind: "raw", bytes: Uint8Array.from(reader.bytes(length)) };
	};
	const data = sub();
	// Compressed names inside the data may end before `end`; the next record starts at `end`.
	if (reader.offset > end) throw new Truncated();
	reader.offset = end;
	return data;
}

function decodeRecord(reader: Reader): DnsRecord {
	const name = reader.name();
	const type = reader.u16();
	const recordClass = reader.u16();
	const ttl = reader.u32();
	const length = reader.u16();
	return {
		name,
		type,
		ttl,
		cacheFlush: (recordClass & TOP_BIT) !== 0,
		data: decodeData(reader, type, length),
	};
}

/**
 * The message in `buffer`, or undefined when it is not a well-formed DNS message. At most
 * `MAX_RECORDS` questions and records are read; the rest of a larger message is ignored.
 */
export function decodeMessage(buffer: Buffer): DnsMessage | undefined {
	try {
		const reader = new Reader(buffer);
		const id = reader.u16();
		const flags = reader.u16();
		const counts = [reader.u16(), reader.u16(), reader.u16(), reader.u16()];
		let budget = MAX_RECORDS;
		const take = (count: number): number => {
			const allowed = Math.min(count, budget);
			budget -= allowed;
			return allowed;
		};
		const questions: DnsQuestion[] = [];
		for (let index = take(counts[0] ?? 0); index > 0; index -= 1) {
			const name = reader.name();
			const type = reader.u16();
			const questionClass = reader.u16();
			questions.push({ name, type, unicastResponse: (questionClass & TOP_BIT) !== 0 });
		}
		const sections: DnsRecord[][] = [];
		for (const count of counts.slice(1)) {
			const section: DnsRecord[] = [];
			for (let index = take(count); index > 0; index -= 1) section.push(decodeRecord(reader));
			sections.push(section);
		}
		return {
			id,
			response: (flags & TOP_BIT) !== 0,
			questions,
			answers: sections[0] ?? [],
			authorities: sections[1] ?? [],
			additionals: sections[2] ?? [],
		};
	} catch (error) {
		if (error instanceof Truncated || error instanceof RangeError) return undefined;
		throw error;
	}
}
