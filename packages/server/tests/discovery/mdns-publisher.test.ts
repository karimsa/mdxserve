import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import {
	mdnsPublisher,
	type MdnsPublisherDeps,
} from "../../src/discovery/adapters/mdns-publisher.js";
import {
	RECORD_TYPE,
	decodeMessage,
	encodeMessage,
	type DnsMessage,
} from "../../src/discovery/dns-message.js";
import { advertRecords, announcement, probe } from "../../src/discovery/responder.js";
import { advert } from "./fixtures.js";

interface Sent {
	message: DnsMessage;
	port: number;
	address: string;
	via: string | undefined;
}

/** A socket that records what is sent and lets a test deliver packets. No network (NF3). */
function fakeSocket(
	options: { bindError?: Error; onSend?: (sent: Sent, socket: FakeSocket) => void } = {},
) {
	const emitter = new EventEmitter();
	let via: string | undefined;
	const socket = {
		sent: [] as Sent[],
		memberships: [] as string[],
		closed: false,
		bound: undefined as number | undefined,
		bind(port: number, callback: () => void) {
			queueMicrotask(() => {
				if (options.bindError) emitter.emit("error", options.bindError);
				else {
					socket.bound = port;
					callback();
				}
			});
		},
		close(callback?: () => void) {
			socket.closed = true;
			callback?.();
		},
		on: (event: string, listener: (...args: unknown[]) => void) => emitter.on(event, listener),
		once: (event: string, listener: (...args: unknown[]) => void) => emitter.once(event, listener),
		removeListener: (event: string, listener: (...args: unknown[]) => void) =>
			emitter.removeListener(event, listener),
		send(bytes: Buffer, port: number, address: string, callback: (error: Error | null) => void) {
			const message = decodeMessage(bytes);
			if (message === undefined) throw new Error("sent a malformed message");
			const sent = { message, port, address, via };
			socket.sent.push(sent);
			options.onSend?.(sent, socket);
			callback(null);
		},
		addMembership(group: string, address: string) {
			socket.memberships.push(`${group}@${address}`);
		},
		dropMembership() {},
		setMulticastInterface(address: string) {
			via = address;
		},
		setMulticastTTL() {},
		setMulticastLoopback() {},
		deliver(message: DnsMessage | Buffer, port = 5353, address = "192.168.1.20") {
			const bytes = Buffer.isBuffer(message) ? message : encodeMessage(message);
			emitter.emit("message", bytes, { port, address, family: "IPv4", size: bytes.length });
		},
	};
	return socket;
}

type FakeSocket = ReturnType<typeof fakeSocket>;

function publisherOn(socket: FakeSocket, clock = { now: 10_000 }) {
	const logs: string[] = [];
	const publisher = mdnsPublisher({
		createSocket: () => socket as unknown as ReturnType<MdnsPublisherDeps["createSocket"]>,
		now: () => clock.now,
		wait: async () => undefined,
		log: (message) => logs.push(message),
	});
	return { publisher, logs };
}

const browse: DnsMessage = {
	id: 0,
	response: false,
	questions: [
		{ name: ["_mdxserve", "_tcp", "local"], type: RECORD_TYPE.PTR, unicastResponse: false },
	],
	answers: [],
	authorities: [],
	additionals: [],
};

describe("mdnsPublisher", () => {
	it("binds 5353, joins the group on each address, probes three times and announces", async () => {
		const socket = fakeSocket();
		const { publisher } = publisherOn(socket);
		const result = await publisher.publish(advert({ addresses: ["192.168.1.10", "10.0.0.5"] }));
		expect(result).toEqual({ instanceName: "box" });
		expect(socket.bound).toBe(5353);
		expect(socket.memberships).toEqual(["224.0.0.251@192.168.1.10", "224.0.0.251@10.0.0.5"]);
		const probes = socket.sent.filter((sent) => !sent.message.response);
		expect(probes).toHaveLength(6);
		const announced = socket.sent.filter((sent) => sent.message.response);
		expect(announced.map((sent) => sent.via)).toEqual(
			expect.arrayContaining(["192.168.1.10", "10.0.0.5"]),
		);
		expect(announced.every((sent) => sent.address === "224.0.0.251" && sent.port === 5353)).toBe(
			true,
		);
	});

	it("sends each interface only its own address for the host name", async () => {
		const socket = fakeSocket();
		const { publisher } = publisherOn(socket);
		await publisher.publish(advert({ addresses: ["192.168.1.10", "172.17.0.1"] }));
		const announced = socket.sent.filter((sent) => sent.message.response);
		expect(announced.length).toBeGreaterThan(0);
		for (const sent of announced) {
			const hosts = sent.message.answers.filter((record) => record.type === RECORD_TYPE.A);
			expect(hosts.map((record) => record.data)).toEqual([{ kind: "a", address: sent.via }]);
		}
		// Let the repeated announcement go out first.
		await new Promise((resolve) => setImmediate(resolve));
		socket.sent.length = 0;
		socket.deliver({
			...browse,
			questions: [
				{ name: ["mdxserve-7f0c2c1e", "local"], type: RECORD_TYPE.A, unicastResponse: false },
			],
		});
		await Promise.resolve();
		await Promise.resolve();
		expect(
			socket.sent.map((sent) => [sent.via, sent.message.answers.map((record) => record.data)]),
		).toEqual([
			["192.168.1.10", [{ kind: "a", address: "192.168.1.10" }]],
			["172.17.0.1", [{ kind: "a", address: "172.17.0.1" }]],
		]);
	});

	it("takes the next name when another responder answers the probe for this one", async () => {
		const other = announcement(
			advertRecords(advert({ port: 5050, hostname: "mdxserve-11111111" }), "box"),
		);
		const socket = fakeSocket({
			onSend: (sent, self) => {
				if (!sent.message.response && sent.message.questions[0]?.name[0] === "box")
					self.deliver(other);
			},
		});
		const { publisher, logs } = publisherOn(socket);
		expect(await publisher.publish(advert())).toEqual({ instanceName: "box (2)" });
		expect(logs).toContain('"box" is taken on this network; trying "box (2)"');
	});

	it("keeps its name when its own probes loop back on two interfaces", async () => {
		const socket = fakeSocket({
			onSend: (sent, self) => {
				if (!sent.message.response) self.deliver(sent.message);
			},
		});
		const { publisher, logs } = publisherOn(socket);
		expect(await publisher.publish(advert({ addresses: ["10.0.0.5", "192.168.1.10"] }))).toEqual({
			instanceName: "box",
		});
		expect(logs).toEqual([]);
	});

	it("defers to a server probing the same name at the same moment, then takes the next name", async () => {
		const otherRecords = advertRecords(
			advert({ port: 9999, hostname: "mdxserve-11111111" }),
			"box",
		);
		let probes = 0;
		const socket = fakeSocket({
			onSend: (sent, self) => {
				if (sent.message.response || sent.message.questions[0]?.name[0] !== "box") return;
				probes += 1;
				// The other server probes too; once it has won, it announces.
				self.deliver(probes === 1 ? probe(otherRecords) : announcement(otherRecords));
			},
		});
		const { publisher, logs } = publisherOn(socket);
		expect(await publisher.publish(advert())).toEqual({ instanceName: "box (2)" });
		expect(logs).toContain('another server is probing for "box"; probing again in a second');
	});

	it("answers a browse on multicast, at most once a second per record", async () => {
		const socket = fakeSocket();
		const clock = { now: 10_000 };
		const { publisher } = publisherOn(socket, clock);
		await publisher.publish(advert());
		socket.sent.length = 0;
		socket.deliver(browse);
		await Promise.resolve();
		expect(socket.sent).toHaveLength(1);
		expect(socket.sent[0]?.message.answers[0]?.type).toBe(RECORD_TYPE.PTR);
		expect(socket.sent[0]?.message.additionals.map((record) => record.type)).toEqual([
			RECORD_TYPE.SRV,
			RECORD_TYPE.TXT,
			RECORD_TYPE.A,
		]);
		socket.deliver(browse);
		await Promise.resolve();
		expect(socket.sent).toHaveLength(1);
		clock.now += 1000;
		socket.deliver(browse);
		await Promise.resolve();
		expect(socket.sent).toHaveLength(2);
	});

	it("answers a legacy query unicast, with its id", async () => {
		const socket = fakeSocket();
		const { publisher } = publisherOn(socket);
		await publisher.publish(advert());
		socket.sent.length = 0;
		socket.deliver({ ...browse, id: 99 }, 50_000, "192.168.1.30");
		await Promise.resolve();
		expect(socket.sent).toEqual([
			expect.objectContaining({
				port: 50_000,
				address: "192.168.1.30",
				message: expect.objectContaining({ id: 99 }),
			}),
		]);
	});

	it("ignores garbage and questions about other services", async () => {
		const socket = fakeSocket();
		const { publisher } = publisherOn(socket);
		await publisher.publish(advert());
		socket.sent.length = 0;
		socket.deliver(Buffer.from([1, 2, 3]));
		socket.deliver({
			...browse,
			questions: [
				{ name: ["_http", "_tcp", "local"], type: RECORD_TYPE.PTR, unicastResponse: false },
			],
		});
		await Promise.resolve();
		expect(socket.sent).toEqual([]);
	});

	it("re-announces changed records on update", async () => {
		const socket = fakeSocket();
		const { publisher } = publisherOn(socket);
		await publisher.publish(advert());
		socket.sent.length = 0;
		await publisher.update(advert({ port: 5050 }));
		const srv = socket.sent[0]?.message.answers.find((record) => record.type === RECORD_TYPE.SRV);
		expect(srv?.data).toMatchObject({ kind: "srv", port: 5050 });
	});

	it("says goodbye with TTL 0 and closes the socket on stop (D11)", async () => {
		const socket = fakeSocket();
		const { publisher } = publisherOn(socket);
		await publisher.publish(advert());
		socket.sent.length = 0;
		await publisher.stop();
		expect(socket.sent).toHaveLength(1);
		expect(socket.sent[0]?.message.answers.every((record) => record.ttl === 0)).toBe(true);
		expect(socket.closed).toBe(true);
	});

	it("rejects and closes when the port cannot be bound", async () => {
		const socket = fakeSocket({ bindError: new Error("bind EACCES 0.0.0.0:5353") });
		const { publisher } = publisherOn(socket);
		await expect(publisher.publish(advert())).rejects.toThrow("EACCES");
		expect(socket.closed).toBe(true);
	});

	it("rejects when it can send on no interface (macOS local network privacy)", async () => {
		const socket = fakeSocket();
		socket.send = (_bytes, port, address, callback) => {
			callback(
				Object.assign(new Error(`send EHOSTUNREACH ${address}:${port}`), { code: "EHOSTUNREACH" }),
			);
		};
		const { publisher } = publisherOn(socket);
		await expect(publisher.publish(advert())).rejects.toThrow(
			"could not send on the local network",
		);
		expect(socket.closed).toBe(true);
	});
});
