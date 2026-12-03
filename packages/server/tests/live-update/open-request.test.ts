import { afterEach, describe, expect, it } from "vitest";
import type { Socket } from "socket.io-client";
import { connected, delay, startHarness, type Harness } from "../helpers/live-update.js";
import { loopbackHostCheck } from "../helpers/http.js";
import { TEST_PAIRED_CALLER } from "../helpers/auth.js";

// The harness authenticates every connection as this one paired device.
const DEVICE = TEST_PAIRED_CALLER.pairedDeviceId;
const CAPABLE = { openRequests: true };

let harness: Harness | undefined;
afterEach(async () => {
	await harness?.close();
	harness = undefined;
});

async function start(): Promise<Harness> {
	harness = await startHarness("full", loopbackHostCheck());
	return harness;
}

/** Answers every open request with `result`, recording the paths it received. */
function answering(socket: Socket, result: unknown): string[] {
	const received: string[] = [];
	socket.on("open-document", (request: { path: string }, ack: (reply: unknown) => void) => {
		received.push(request.path);
		ack(result);
	});
	return received;
}

async function open(...auths: Array<Record<string, unknown>>): Promise<Socket[]> {
	const sockets: Socket[] = [];
	for (const auth of auths) {
		if (harness === undefined) throw new Error("start the harness first");
		const socket = harness.client({}, auth);
		await connected(socket);
		sockets.push(socket);
		// Connections are told apart by when they connected.
		await delay(5);
	}
	return sockets;
}

describe("DeviceConnections presence (S12, S13)", () => {
	it("is none with no connection, too-old when none declared open requests, ready when one did", async () => {
		const { liveUpdates } = await start();
		expect(liveUpdates.presence(DEVICE)).toBe("none");
		const [old] = await open({});
		expect(liveUpdates.presence(DEVICE)).toBe("too-old");
		await open({ openRequests: "yes" });
		expect(liveUpdates.presence(DEVICE)).toBe("too-old");
		await open(CAPABLE);
		expect(liveUpdates.presence(DEVICE)).toBe("ready");
		expect(liveUpdates.presence("SomeOtherDevice1")).toBe("none");
		old.disconnect();
	});
});

describe("sendOpenRequest (S14, S15, S16)", () => {
	it("sends to the connection that connected last when none reported focus, and to it alone", async () => {
		const { liveUpdates } = await start();
		const [first, second] = await open(CAPABLE, CAPABLE);
		const toFirst = answering(first, { result: "opened" });
		const toSecond = answering(second, { result: "asked" });
		expect(await liveUpdates.sendOpenRequest(DEVICE, "/r/doc.md")).toBe("asked");
		expect(toSecond).toEqual(["/r/doc.md"]);
		expect(toFirst).toEqual([]);
	});

	it("sends to the connection that reported focus last", async () => {
		const { liveUpdates } = await start();
		const [first, second, third] = await open(CAPABLE, CAPABLE, CAPABLE);
		const received = [first, second, third].map((socket) =>
			answering(socket, { result: "opened" }),
		);
		first.emit("focused");
		await delay(20);
		second.emit("focused");
		await delay(20);
		expect(await liveUpdates.sendOpenRequest(DEVICE, "/r/doc.md")).toBe("opened");
		expect(received.map((paths) => paths.length)).toEqual([0, 1, 0]);
		first.emit("focused");
		await delay(20);
		await liveUpdates.sendOpenRequest(DEVICE, "/r/other.md");
		expect(received.map((paths) => paths.length)).toEqual([1, 1, 0]);
	});

	it("never sends to a connection that did not declare open requests, even one in front", async () => {
		const { liveUpdates } = await start();
		const [capable, old] = await open(CAPABLE, {});
		const toCapable = answering(capable, { result: "opened" });
		const toOld = answering(old, { result: "opened" });
		old.emit("focused");
		await delay(20);
		expect(await liveUpdates.sendOpenRequest(DEVICE, "/r/doc.md")).toBe("opened");
		expect(toCapable).toHaveLength(1);
		expect(toOld).toHaveLength(0);
	});

	it("is no-answer for a malformed answer, and with no capable connection", async () => {
		const { liveUpdates } = await start();
		expect(await liveUpdates.sendOpenRequest(DEVICE, "/r/doc.md")).toBe("no-answer");
		const [socket] = await open(CAPABLE);
		answering(socket, { result: "maybe" });
		expect(await liveUpdates.sendOpenRequest(DEVICE, "/r/doc.md")).toBe("no-answer");
	});

	it("waits at most 5 seconds for an answer", async () => {
		const { liveUpdates } = await start();
		const [socket] = await open(CAPABLE);
		const received: string[] = [];
		socket.on("open-document", (request: { path: string }) => received.push(request.path));
		const started = Date.now();
		expect(await liveUpdates.sendOpenRequest(DEVICE, "/r/doc.md")).toBe("no-answer");
		const waited = Date.now() - started;
		expect(received).toEqual(["/r/doc.md"]);
		expect(waited).toBeGreaterThanOrEqual(4900);
		expect(waited).toBeLessThan(6000);
	}, 10_000);
});
