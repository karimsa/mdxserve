import dgram from "node:dgram";
import type { Advert } from "../advert.js";
import { decodeMessage, encodeMessage, type DnsMessage } from "../dns-message.js";
import {
	advertRecords,
	announcement,
	answerQuery,
	goodbye,
	isConflict,
	isLegacyQuery,
	losesProbeTiebreak,
	legacyReply,
	onInterface,
	probe,
	recordKey,
	renamedInstance,
	response,
	type AdvertRecords,
} from "../responder.js";
import type { AdvertPublisher } from "../service.js";
import { errorText } from "../error-text.js";

const MDNS_GROUP = "224.0.0.251";
const MDNS_PORT = 5353;
/** RFC 6762 section 8.1: three probes 250 ms apart. */
const PROBE_INTERVAL_MS = 250;
const PROBE_COUNT = 3;
/** Give up renaming after this many conflicts, and probing after this many rounds. */
const MAX_RENAMES = 10;
const MAX_PROBES = 20;
/** RFC 6762 section 8.2: the loser of a simultaneous probe waits a second and probes again. */
const TIEBREAK_WAIT_MS = 1000;
/** RFC 6762 section 8.3: the announcement is repeated once, a second later. */
const ANNOUNCE_REPEAT_MS = 1000;
/** RFC 6762 section 6: a record is multicast at most once a second. */
const ANSWER_INTERVAL_MS = 1000;

/** The part of a `dgram.Socket` the publisher uses, so a test can pass a fake one. */
type MdnsSocket = Pick<
	dgram.Socket,
	| "bind"
	| "close"
	| "on"
	| "once"
	| "removeListener"
	| "send"
	| "addMembership"
	| "dropMembership"
	| "setMulticastInterface"
	| "setMulticastTTL"
	| "setMulticastLoopback"
>;

export interface MdnsPublisherDeps {
	createSocket(): MdnsSocket;
	now(): number;
	wait(ms: number): Promise<void>;
	/** Where a socket error that arrives after publishing goes (`MDXSERVE_DEBUG` only). */
	log(message: string): void;
}

function realDeps(debug: boolean): MdnsPublisherDeps {
	return {
		createSocket: () => dgram.createSocket({ type: "udp4", reuseAddr: true }),
		now: Date.now,
		wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms).unref()),
		log: (message) => {
			if (debug) console.error(`mdxserve: mDNS: ${message}`);
		},
	};
}

/**
 * The advert publisher: a publish-only multicast DNS responder on UDP 5353, IPv4 only. It
 * shares the port with the system's responder (`reuseAddr`), probes the instance name and
 * takes `name (2)` when another responder owns it, announces twice, answers questions about
 * its own records (at most once a second per record on multicast, unicast to legacy
 * resolvers), and sends goodbyes on `stop`. No rules about what is advertised live here.
 */
export function mdnsPublisher(
	deps: MdnsPublisherDeps = realDeps(Boolean(process.env.MDXSERVE_DEBUG)),
): AdvertPublisher {
	let socket: MdnsSocket | undefined;
	let advert: Advert | undefined;
	let instanceName = "";
	let records: AdvertRecords | undefined;
	let joined = new Set<string>();
	let probing: AdvertRecords | undefined;
	let conflicted = false;
	let deferred = false;
	const lastSent = new Map<string, number>();

	async function sendTo(message: DnsMessage, port: number, address: string): Promise<void> {
		const bytes = encodeMessage(message);
		await new Promise<void>((resolve, reject) => {
			socket?.send(bytes, port, address, (error) => (error ? reject(error) : resolve()));
		});
	}

	/**
	 * Multicast on every advertised interface, one after another (the interface is socket
	 * state). Rejects only when it could be sent on none of them.
	 */
	async function multicast(message: DnsMessage, scope: AdvertRecords): Promise<void> {
		const errors: string[] = [];
		let attempts = 0;
		for (const address of joined) {
			const scoped = onInterface(message, scope, address);
			if (scoped === undefined) continue;
			attempts += 1;
			try {
				socket?.setMulticastInterface(address);
				await sendTo(scoped, MDNS_PORT, MDNS_GROUP);
			} catch (error) {
				errors.push(`${address}: ${errorText(error)}`);
			}
		}
		if (errors.length > 0 && errors.length === attempts) {
			throw new Error(`could not send on the local network (${errors.join("; ")})`);
		}
	}

	function onMessage(bytes: Buffer, from: dgram.RemoteInfo): void {
		try {
			const message = decodeMessage(bytes);
			if (message === undefined) return;
			if (probing !== undefined && isConflict(message, probing)) {
				conflicted = true;
				return;
			}
			if (probing !== undefined && losesProbeTiebreak(message, probing)) {
				deferred = true;
				return;
			}
			if (records === undefined || probing !== undefined) return;
			const answer = answerQuery(message, records);
			if (answer === undefined) return;
			if (isLegacyQuery(from.port)) {
				void sendTo(legacyReply(message, answer), from.port, from.address).catch(() => undefined);
				return;
			}
			const now = deps.now();
			const fresh = answer.answers.filter(
				(record) => now - (lastSent.get(recordKey(record)) ?? -Infinity) >= ANSWER_INTERVAL_MS,
			);
			if (fresh.length === 0) return;
			for (const record of [...fresh, ...answer.additionals]) lastSent.set(recordKey(record), now);
			void multicast(response(fresh, answer.additionals), records).catch((error: unknown) =>
				deps.log(errorText(error)),
			);
		} catch (error) {
			// A packet from the network must never take the server down.
			deps.log(errorText(error));
		}
	}

	function join(addresses: readonly string[]): void {
		const next = new Set<string>();
		for (const address of addresses) {
			try {
				if (!joined.has(address)) socket?.addMembership(MDNS_GROUP, address);
				next.add(address);
			} catch (error) {
				deps.log(`could not join ${MDNS_GROUP} on ${address}: ${errorText(error)}`);
			}
		}
		for (const address of joined) {
			if (next.has(address)) continue;
			try {
				socket?.dropMembership(MDNS_GROUP, address);
			} catch {
				// The interface is already gone, and its membership with it.
			}
		}
		joined = next;
	}

	async function open(): Promise<MdnsSocket> {
		const created = deps.createSocket();
		try {
			await new Promise<void>((resolve, reject) => {
				const onError = (error: Error) => reject(error);
				created.once("error", onError);
				created.bind(MDNS_PORT, () => {
					created.removeListener("error", onError);
					resolve();
				});
			});
		} catch (error) {
			try {
				created.close();
			} catch {
				// Never bound, so there may be nothing to close.
			}
			throw error;
		}
		created.on("error", (error) => deps.log(error.message));
		created.on("message", onMessage);
		created.setMulticastTTL(255);
		// Lets the system's own responder on this machine (dns-sd, Safari) see the advert.
		created.setMulticastLoopback(true);
		return created;
	}

	/**
	 * Probe `name`: `ok` when nobody else answered for it, `taken` when another responder owns
	 * it, `deferred` when another server probed for it at the same moment and won the tie-break
	 * (RFC 6762 section 8.2).
	 */
	async function probeName(next: Advert, name: string): Promise<"ok" | "taken" | "deferred"> {
		const candidate = advertRecords(next, name);
		probing = candidate;
		conflicted = false;
		deferred = false;
		try {
			for (let count = 0; count < PROBE_COUNT; count += 1) {
				await multicast(probe(candidate), candidate);
				await deps.wait(PROBE_INTERVAL_MS);
				// Set by `onMessage` while this waited.
				if (conflicted) return "taken";
				if (deferred) return "deferred";
			}
			return "ok";
		} finally {
			probing = undefined;
		}
	}

	/** The first name in `next.instanceName`, `name (2)`, … that this server may own. */
	async function claimName(next: Advert): Promise<string> {
		let name = next.instanceName;
		let attempt = 1;
		for (let tries = 0; tries < MAX_PROBES; tries += 1) {
			const outcome = await probeName(next, name);
			if (outcome === "ok") return name;
			if (outcome === "deferred") {
				deps.log(`another server is probing for "${name}"; probing again in a second`);
				await deps.wait(TIEBREAK_WAIT_MS);
				continue;
			}
			attempt += 1;
			if (attempt > MAX_RENAMES) break;
			const renamed = renamedInstance(next.instanceName, attempt);
			deps.log(`"${name}" is taken on this network; trying "${renamed}"`);
			name = renamed;
		}
		throw new Error(`could not claim the name "${next.instanceName}" on this network`);
	}

	async function close(): Promise<void> {
		const current = socket;
		socket = undefined;
		records = undefined;
		advert = undefined;
		joined = new Set();
		lastSent.clear();
		if (current === undefined) return;
		await new Promise<void>((resolve) => {
			try {
				current.close(() => resolve());
			} catch {
				resolve();
			}
		});
	}

	return {
		async publish(next) {
			if (socket !== undefined) await close();
			try {
				socket = await open();
				join(next.addresses);
				if (joined.size === 0) throw new Error("could not join the mDNS group on any interface");
				const name = await claimName(next);
				instanceName = name;
				advert = next;
				records = advertRecords(next, name);
				await multicast(announcement(records), records);
				const announced = records;
				void deps
					.wait(ANNOUNCE_REPEAT_MS)
					.then(() =>
						records === announced
							? multicast(announcement(announced), announced).catch(() => undefined)
							: undefined,
					);
				return { instanceName: name };
			} catch (error) {
				await close();
				throw error;
			}
		},

		async update(next) {
			if (socket === undefined || advert === undefined) {
				await this.publish(next);
				return;
			}
			join(next.addresses);
			advert = next;
			records = advertRecords(next, instanceName);
			lastSent.clear();
			// Cache-flush records replace what caches hold for the instance and the host.
			await multicast(announcement(records), records);
		},

		async stop() {
			try {
				if (records !== undefined) await multicast(goodbye(records), records);
			} finally {
				await close();
			}
		},
	};
}
