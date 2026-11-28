import { describe, expect, it } from "vitest";
import type { NetworkInterfaceInfo } from "node:os";
import { HostCheckService, type HostRequest } from "../../src/host-check/service.js";
import { interfaces, SERVER_ID } from "./fixtures.js";

/** A tailnet source whose detection finds `state.found` and counts its runs. */
function tailnet(initial: string[] = []) {
	const state = { refreshes: 0, hosts: new Set(initial) as ReadonlySet<string>, found: initial };
	return {
		state,
		source: {
			current: () => state.hosts,
			dnsName: () => undefined,
			refresh: async () => {
				state.refreshes += 1;
				state.hosts = new Set(state.found);
			},
		},
	};
}

function service(options: {
	bindHost?: string;
	readInterfaces?: () => NodeJS.Dict<NetworkInterfaceInfo[]>;
	tailnetSource?: ReturnType<typeof tailnet>["source"];
	clock?: { now: number };
}) {
	const clock = options.clock ?? { now: 0 };
	return new HostCheckService({
		bindHost: options.bindHost ?? "127.0.0.1",
		listenAddress: () => options.bindHost ?? "127.0.0.1",
		interfaces: options.readInterfaces ?? (() => interfaces),
		machineHostname: () => "karims-mbp",
		serverId: SERVER_ID,
		tailnet: options.tailnetSource,
		allowHosts: [],
		now: () => clock.now,
	});
}

const loopback = (host: string | undefined): HostRequest => ({
	host,
	localAddress: "127.0.0.1",
	localPort: 4040,
	remoteAddress: "127.0.0.1",
});

describe("HostCheckService", () => {
	it("allows the loopback names and refuses a rebinding name with a message naming --allow-host", async () => {
		const hosts = service({});
		expect(await hosts.check(loopback("localhost:4040"))).toEqual({ kind: "allowed" });
		const refused = await hosts.check(loopback("evil.example:4040"));
		expect(refused).toMatchObject({ kind: "refused", reason: "unknown" });
		if (refused.kind === "refused") {
			expect(refused.message).toContain('"evil.example:4040"');
			expect(refused.message).toContain("--allow-host evil.example");
		}
	});

	it("answers a server bound to an IPv4-mapped address by the URL a browser makes of it", async () => {
		const hosts = service({ bindHost: "::ffff:127.0.0.1" });
		const request: HostRequest = {
			host: new URL("http://[::ffff:127.0.0.1]:4040").host,
			localAddress: "::ffff:127.0.0.1",
			localPort: 4040,
			remoteAddress: "::ffff:127.0.0.1",
		};
		expect(request.host).toBe("[::ffff:7f00:1]:4040");
		expect(await hosts.check(request)).toEqual({ kind: "allowed" });
	});

	it("refuses a missing and a malformed Host", async () => {
		const hosts = service({});
		expect(await hosts.check(loopback(undefined))).toMatchObject({ reason: "missing" });
		expect(await hosts.check(loopback(""))).toMatchObject({ reason: "missing" });
		expect(await hosts.check(loopback("a/b"))).toMatchObject({ reason: "malformed" });
	});

	it("reads the interfaces at most every 10 seconds while requests hit, and again on a miss after a second", async () => {
		const clock = { now: 0 };
		let reads = 0;
		let current = interfaces;
		const hosts = service({
			bindHost: "0.0.0.0",
			clock,
			readInterfaces: () => {
				reads += 1;
				return current;
			},
		});
		const lan = (host: string): HostRequest => ({
			host,
			localAddress: "192.168.1.5",
			localPort: 4040,
			remoteAddress: "192.168.1.20",
		});
		for (let index = 0; index < 50; index += 1) await hosts.check(lan("192.168.1.5:4040"));
		expect(reads).toBe(1);

		// A new address, before the snapshot is a second old: the miss does not read again.
		current = { ...interfaces, en1: [{ ...interfaces.en0![0]!, address: "10.0.0.7" }] };
		clock.now = 500;
		expect((await hosts.check(lan("10.0.0.7:4040"))).kind).toBe("refused");
		expect(reads).toBe(1);
		clock.now = 1500;
		expect((await hosts.check(lan("10.0.0.7:4040"))).kind).toBe("allowed");
		expect(reads).toBe(2);
		clock.now = 2000;
		for (let index = 0; index < 50; index += 1) await hosts.check(lan("evil.example:4040"));
		expect(reads).toBe(2);
		clock.now = 12_000;
		await hosts.check(lan("192.168.1.5:4040"));
		expect(reads).toBe(3);
	});

	it("asks Tailscale again on a miss for a *.ts.net name only, and accepts a serve address added since", async () => {
		const { state, source } = tailnet([]);
		const hosts = service({ tailnetSource: source });
		expect((await hosts.check(loopback("evil.example"))).kind).toBe("refused");
		expect(state.refreshes).toBe(0);
		state.found = ["box.tail1234.ts.net"];
		expect(await hosts.check(loopback("box.tail1234.ts.net"))).toEqual({ kind: "allowed" });
		expect(state.refreshes).toBe(1);
		// Now in the snapshot: no refresh.
		expect(await hosts.check(loopback("box.tail1234.ts.net"))).toEqual({ kind: "allowed" });
		expect(state.refreshes).toBe(1);
	});

	it("logs each refused host once, at most 20 of them, then says it stops", async () => {
		const hosts = service({});
		const lines: (string | undefined)[] = [];
		for (let round = 0; round < 3; round += 1) {
			for (let index = 0; index < 30; index += 1) {
				const result = await hosts.check(loopback(`evil${index}.example`));
				if (result.kind === "refused") lines.push(result.logLine);
			}
		}
		const printed = lines.filter((line) => line !== undefined);
		expect(printed).toHaveLength(21);
		expect(printed[0]).toContain('Host "evil0.example" from 127.0.0.1');
		expect(printed[20]).toContain("further ones are not logged");
	});

	it("says why in the log line of a missing and a malformed Host", async () => {
		const hosts = service({});
		const missing = await hosts.check(loopback(undefined));
		const malformed = await hosts.check(loopback("a/b"));
		expect(missing.kind === "refused" && missing.logLine).toBe(
			"mdxserve: refused a request from 127.0.0.1; it has no Host header",
		);
		expect(malformed.kind === "refused" && malformed.logLine).toBe(
			'mdxserve: refused a request with Host "a/b" from 127.0.0.1; its Host header is not a host name',
		);
	});
});
