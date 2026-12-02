import http from "node:http";
import os from "node:os";
import type { AddressInfo } from "node:net";
import { afterEach, expect, it } from "vitest";
import { io as connect, type Socket } from "socket.io-client";
import { LIVE_UPDATE_PATH } from "@mdxserve/shared/live-update";
import { attachLiveUpdates, type LiveUpdates } from "../../src/live-update/server.js";
import { liveUpdatePeerCheck } from "../../src/http/host.js";
import { cookieNames, readSocketCredential } from "../../src/http/credentials.js";
import { DocsService } from "../../src/docs/service.js";
import { RootsService } from "../../src/roots/service.js";
import { fixtureRegistry as registry } from "../fixtures/registry.js";
import { loopbackHostCheck } from "../helpers/http.js";
import { pairDevice, testAuth, testClock } from "../helpers/auth.js";
import { TEST_IDENTITY } from "../helpers/server-info.js";

const names = cookieNames(TEST_IDENTITY.id);
const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
	for (const cleanup of cleanups.splice(0)) await cleanup();
});

async function start(auth: ReturnType<typeof testAuth>["auth"]) {
	const server = http.createServer((_, res) => res.end());
	const liveUpdates: LiveUpdates = attachLiveUpdates(server, {
		docs: new DocsService(new RootsService(os.tmpdir(), os.homedir(), []), registry),
		permissions: "full",
		acceptsPeer: liveUpdatePeerCheck(loopbackHostCheck()),
		auth: {
			authenticate: (req, token) =>
				auth.authenticate(readSocketCredential(req, token, names), { sameMachine: false }),
			onPairedDeviceEnded: (listener) => auth.onPairedDeviceEnded(listener),
		},
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const { port } = server.address() as AddressInfo;
	const sockets: Socket[] = [];
	cleanups.push(async () => {
		for (const socket of sockets) socket.disconnect();
		liveUpdates.close();
		await new Promise<void>((resolve) => server.close(() => resolve()));
	});
	return (options: { token?: string; cookie?: string }) => {
		const socket = connect(`http://127.0.0.1:${port}`, {
			path: LIVE_UPDATE_PATH,
			transports: ["websocket"],
			reconnection: false,
			forceNew: true,
			auth: options.token ? { token: options.token } : {},
			extraHeaders: options.cookie ? { cookie: `${names.auth}=${options.cookie}` } : {},
		});
		sockets.push(socket);
		return socket;
	};
}

function connected(socket: Socket): Promise<void> {
	return new Promise((resolve, reject) => {
		socket.once("connect", () => resolve());
		socket.once("connect_error", reject);
	});
}

it("drops a connection when its auth token expires", async () => {
	// A clock one second short of the token lifetime, so the token expires a second from now.
	const clock = testClock(Math.floor(Date.now() / 1000) - 3599);
	const { auth } = testAuth({ clock });
	const { redeemed } = await pairDevice(auth);
	const open = await start(auth);
	const socket = open({ token: redeemed.authToken });
	await connected(socket);
	const reason = await new Promise<string>((resolve) => socket.once("disconnect", resolve));
	// The transport closes, so a client reconnects with a fresh token, or is refused.
	expect(reason).toBe("transport close");
}, 10_000);

/** A clock at the real time, so the connection's expiry timer is the token's. */
const realClock = () => testClock(Math.floor(Date.now() / 1000));

it("drops every connection when the key rotates, and refuses the old token after", async () => {
	const { auth } = testAuth({ clock: realClock() });
	const { redeemed } = await pairDevice(auth);
	const open = await start(auth);
	const first = open({ cookie: redeemed.authToken });
	const second = open({ token: redeemed.authToken });
	await Promise.all([connected(first), connected(second)]);
	const reasons = Promise.all(
		[first, second].map(
			(socket) => new Promise<string>((resolve) => socket.once("disconnect", resolve)),
		),
	);
	await auth.rotateKey();
	expect(await reasons).toEqual(["io server disconnect", "io server disconnect"]);
	await expect(connected(open({ token: redeemed.authToken }))).rejects.toMatchObject({
		data: { code: "unauthorized" },
	});
});

it("keeps other pairedDevices connected when one is unpaired", async () => {
	const { auth } = testAuth({ clock: realClock() });
	const one = (await pairDevice(auth)).redeemed;
	const two = (await pairDevice(auth)).redeemed;
	const open = await start(auth);
	const kept = open({ token: two.authToken });
	const dropped = open({ token: one.authToken });
	await Promise.all([connected(kept), connected(dropped)]);
	const gone = new Promise<string>((resolve) => dropped.once("disconnect", resolve));
	auth.end(one.pairedDeviceId);
	expect(await gone).toBe("io server disconnect");
	await new Promise((resolve) => setTimeout(resolve, 100));
	expect(kept.connected).toBe(true);
});

it("keeps a connection whose token expires further ahead than a timer can hold", async () => {
	// The service's clock is far ahead of Date.now(): a timer of that length would overflow and fire at once.
	const { auth } = testAuth({
		clock: testClock(Math.floor(Date.now() / 1000) + 10 * 86_400 * 365),
	});
	const { redeemed } = await pairDevice(auth);
	const open = await start(auth);
	const socket = open({ token: redeemed.authToken });
	await connected(socket);
	await new Promise((resolve) => setTimeout(resolve, 300));
	expect(socket.connected).toBe(true);
});
