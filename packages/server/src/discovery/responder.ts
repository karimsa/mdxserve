import { BONJOUR_TYPE } from "@mdxserve/shared/discovery";
import type { Advert } from "./advert.js";
import {
	RECORD_TYPE,
	compareData,
	sameData,
	sameName,
	type DnsMessage,
	type DnsName,
	type DnsQuestion,
	type DnsRecord,
} from "./dns-message.js";

/**
 * What a publish-only multicast DNS responder (RFC 6762, DNS-SD RFC 6763) says about one
 * advert: its records, which of them answer a question, its probe, its announcement and its
 * goodbye. Pure; `adapters/mdns-publisher.ts` owns the socket and the timers.
 */

/** RFC 6762 section 10: 120 seconds for records naming a host, 75 minutes for the rest. */
const HOST_TTL = 120;
const OTHER_TTL = 4500;
/** RFC 6762 section 6.7: at most 10 seconds in an answer to a legacy unicast query. */
const LEGACY_TTL = 10;
const MAX_LABEL_BYTES = 63;

const SERVICE: DnsName = [...BONJOUR_TYPE.split("."), "local"];
const SERVICES_META: DnsName = ["_services", "_dns-sd", "_udp", "local"];

export interface AdvertRecords {
	/** `_mdxserve._tcp.local` PTR to the instance. */
	pointer: DnsRecord;
	/** `_services._dns-sd._udp.local` PTR to `_mdxserve._tcp.local` (service type enumeration). */
	enumeration: DnsRecord;
	service: DnsRecord;
	text: DnsRecord;
	hosts: DnsRecord[];
}

/** Every record of the advert under the instance name `instanceName`. */
export function advertRecords(advert: Advert, instanceName: string): AdvertRecords {
	const instance: DnsName = [instanceName, ...SERVICE];
	const host: DnsName = [advert.hostname, "local"];
	const txt = advert.txt;
	return {
		pointer: {
			name: SERVICE,
			type: RECORD_TYPE.PTR,
			ttl: OTHER_TTL,
			cacheFlush: false,
			data: { kind: "ptr", target: instance },
		},
		enumeration: {
			name: SERVICES_META,
			type: RECORD_TYPE.PTR,
			ttl: OTHER_TTL,
			cacheFlush: false,
			data: { kind: "ptr", target: SERVICE },
		},
		service: {
			name: instance,
			type: RECORD_TYPE.SRV,
			ttl: HOST_TTL,
			cacheFlush: true,
			data: { kind: "srv", priority: 0, weight: 0, port: advert.port, target: host },
		},
		text: {
			name: instance,
			type: RECORD_TYPE.TXT,
			ttl: OTHER_TTL,
			cacheFlush: true,
			data: {
				kind: "txt",
				entries: [
					`v=${txt.v}`,
					`id=${txt.id}`,
					...(txt.lan === undefined ? [] : [`lan=${txt.lan}`]),
					...(txt.ts === undefined ? [] : [`ts=${txt.ts}`]),
				],
			},
		},
		hosts: advert.addresses.map((address) => ({
			name: host,
			type: RECORD_TYPE.A,
			ttl: HOST_TTL,
			cacheFlush: true,
			data: { kind: "a", address },
		})),
	};
}

function allRecords(records: AdvertRecords): DnsRecord[] {
	return [records.pointer, records.enumeration, records.service, records.text, ...records.hosts];
}

function matches(question: DnsQuestion, record: DnsRecord): boolean {
	return (
		sameName(question.name, record.name) &&
		(question.type === RECORD_TYPE.ANY || question.type === record.type)
	);
}

/** RFC 6762 section 7.1: the asker already holds this record with at least half its TTL. */
function knownAnswer(query: DnsMessage, record: DnsRecord): boolean {
	return query.answers.some(
		(known) =>
			sameName(known.name, record.name) &&
			known.type === record.type &&
			sameData(known.data, record.data) &&
			known.ttl >= record.ttl / 2,
	);
}

function keyOf(record: DnsRecord): string {
	return `${record.name.join(".").toLowerCase()}/${record.type}/${JSON.stringify(record.data)}`;
}

function unique(records: readonly DnsRecord[]): DnsRecord[] {
	const seen = new Set<string>();
	return records.filter((record) => {
		const key = keyOf(record);
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});
}

export interface Answer {
	answers: DnsRecord[];
	additionals: DnsRecord[];
}

/**
 * The records that answer `query`, with the ones a browser needs next as additionals (RFC 6763
 * section 12): SRV, TXT and the host's addresses after a PTR, the addresses after an SRV.
 * Undefined when nothing of ours is asked for, or the message is a response.
 */
export function answerQuery(query: DnsMessage, records: AdvertRecords): Answer | undefined {
	if (query.response) return undefined;
	const answers = unique(
		query.questions.flatMap((question) =>
			allRecords(records).filter(
				(record) => matches(question, record) && !knownAnswer(query, record),
			),
		),
	);
	if (answers.length === 0) return undefined;
	const wanted: DnsRecord[] = [];
	for (const answer of answers) {
		if (answer === records.pointer) wanted.push(records.service, records.text, ...records.hosts);
		if (answer === records.service) wanted.push(...records.hosts);
	}
	const answered = new Set(answers.map(keyOf));
	return {
		answers,
		additionals: unique(wanted).filter((record) => !answered.has(keyOf(record))),
	};
}

/** Whether a query came from a legacy resolver (not from port 5353): it is answered unicast. */
export function isLegacyQuery(sourcePort: number): boolean {
	return sourcePort !== 5353;
}

/** RFC 6762 section 6.7: the reply to a legacy query echoes its id and questions, with short TTLs. */
export function legacyReply(query: DnsMessage, answer: Answer): DnsMessage {
	const shorten = (record: DnsRecord): DnsRecord => ({
		...record,
		ttl: Math.min(record.ttl, LEGACY_TTL),
		cacheFlush: false,
	});
	return {
		id: query.id,
		response: true,
		questions: query.questions,
		answers: answer.answers.map(shorten),
		authorities: [],
		additionals: answer.additionals.map(shorten),
	};
}

/** A multicast response: id 0, no questions (RFC 6762 section 18). */
export function response(
	answers: readonly DnsRecord[],
	additionals: readonly DnsRecord[] = [],
): DnsMessage {
	return { id: 0, response: true, questions: [], answers, authorities: [], additionals };
}

/** The unsolicited response that tells the network the advert is there (RFC 6762 section 8.3). */
export function announcement(records: AdvertRecords): DnsMessage {
	return response(allRecords(records));
}

/** The advert's records with TTL 0, which tells every cache to drop them (RFC 6762 section 10.1). */
export function goodbye(records: AdvertRecords): DnsMessage {
	return response(
		[records.pointer, records.service, records.text, ...records.hosts].map((record) => ({
			...record,
			ttl: 0,
		})),
	);
}

/**
 * The probe for the instance and host names (RFC 6762 section 8.1): an ANY question for each,
 * with the records we mean to own in the authority section.
 */
export function probe(records: AdvertRecords): DnsMessage {
	const questions: DnsQuestion[] = [
		{ name: records.service.name, type: RECORD_TYPE.ANY, unicastResponse: true },
		...(records.hosts[0] === undefined
			? []
			: [{ name: records.hosts[0].name, type: RECORD_TYPE.ANY, unicastResponse: true }]),
	];
	return {
		id: 0,
		response: false,
		questions,
		answers: [],
		authorities: [records.service, records.text, ...records.hosts],
		additionals: [],
	};
}

/**
 * Whether `message` is another responder's answer claiming one of our unique names with other
 * data: the instance name (SRV, TXT) or the host name (A). Our own records looped back are not
 * a conflict.
 */
export function isConflict(message: DnsMessage, records: AdvertRecords): boolean {
	if (!message.response) return false;
	const ours = [records.service, records.text, ...records.hosts];
	return [...message.answers, ...message.additionals, ...message.authorities].some(
		(theirs) =>
			ours.some((own) => sameName(own.name, theirs.name) && own.type === theirs.type) &&
			!ours.some(
				(own) =>
					sameName(own.name, theirs.name) &&
					own.type === theirs.type &&
					sameData(own.data, theirs.data),
			),
	);
}

/**
 * Whether a simultaneous probe from another host for one of our names beats ours (RFC 6762
 * section 8.2): its authority records for that name, compared with ours by type and data
 * bytes, sort later. Our own probe looped back is identical, so it never wins.
 */
export function losesProbeTiebreak(message: DnsMessage, records: AdvertRecords): boolean {
	if (message.response) return false;
	const ours = [records.service, records.text, ...records.hosts];
	const names = [records.service.name, ...records.hosts.slice(0, 1).map((host) => host.name)];
	return names.some((name) => {
		if (!message.questions.some((question) => sameName(question.name, name))) return false;
		const mine = ours.filter((record) => sameName(record.name, name));
		const theirs = message.authorities.filter((record) => sameName(record.name, name));
		return theirs.length > 0 && compareRecordSets(theirs, mine) > 0;
	});
}

function compareRecordSets(left: readonly DnsRecord[], right: readonly DnsRecord[]): number {
	const sorted = (records: readonly DnsRecord[]) =>
		[...records].sort((one, two) => one.type - two.type || compareData(one.data, two.data));
	const [leftSorted, rightSorted] = [sorted(left), sorted(right)];
	for (let index = 0; index < Math.min(leftSorted.length, rightSorted.length); index += 1) {
		const one = leftSorted[index];
		const two = rightSorted[index];
		if (one === undefined || two === undefined) break;
		const order = one.type - two.type || compareData(one.data, two.data);
		if (order !== 0) return order;
	}
	return leftSorted.length - rightSorted.length;
}

/** Truncate to at most `maxBytes` of UTF-8 without splitting a character. */
function truncateUtf8(text: string, maxBytes: number): string {
	let out = "";
	for (const character of text) {
		if (Buffer.byteLength(out + character) > maxBytes) break;
		out += character;
	}
	return out;
}

/**
 * The instance name to try after a conflict (RFC 6763 appendix D): `box (2)`, `box (3)`, …,
 * still one DNS label.
 */
export function renamedInstance(name: string, attempt: number): string {
	const suffix = ` (${attempt})`;
	return truncateUtf8(name, MAX_LABEL_BYTES - suffix.length) + suffix;
}

/**
 * The message as sent on the interface holding `address`: of this advert's host records, only
 * the one for `address`, so a phone on Wi-Fi never learns a Docker bridge's address. Undefined
 * when nothing is left to answer.
 */
export function onInterface(
	message: DnsMessage,
	records: AdvertRecords,
	address: string,
): DnsMessage | undefined {
	const keep = (record: DnsRecord) =>
		!(
			record.type === RECORD_TYPE.A &&
			records.hosts.some((host) => sameName(host.name, record.name)) &&
			!(record.data.kind === "a" && record.data.address === address)
		);
	const answers = message.answers.filter(keep);
	if (message.response && answers.length === 0) return undefined;
	return {
		...message,
		answers,
		authorities: message.authorities.filter(keep),
		additionals: message.additionals.filter(keep),
	};
}

/** The key the responder throttles a multicast answer by: one per record per second. */
export function recordKey(record: DnsRecord): string {
	return keyOf(record);
}
