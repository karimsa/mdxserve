import { describe, expect, it } from "vitest";
import { TailnetHosts } from "../../src/tailscale/tailnet-hosts.js";
import type { TailscaleDetection } from "../../src/tailscale/service.js";

function running(hosts: string[]): TailscaleDetection {
	return {
		kind: "running",
		cli: "tailscale",
		dnsName: "box.tail1.ts.net",
		addresses: hosts.map((host) => ({ host, url: `https://${host}/`, funnel: false })),
		unsupportedPaths: [],
		suggestedHttpsPort: 4040,
	};
}

describe("TailnetHosts", () => {
	it("holds the lower-cased hosts of a running detection", async () => {
		const hosts = new TailnetHosts(async () =>
			running(["Box.Tail1.ts.net", "box.tail1.ts.net:8443"]),
		);
		expect(hosts.current().size).toBe(0);
		await hosts.detect();
		expect([...hosts.current()]).toEqual(["box.tail1.ts.net", "box.tail1.ts.net:8443"]);
	});

	it("runs detection once, however often it is asked", async () => {
		let calls = 0;
		const hosts = new TailnetHosts(async () => {
			calls += 1;
			return running([`host${calls}.ts.net`]);
		});
		await Promise.all([hosts.detect(), hosts.detect()]);
		await hosts.detect();
		expect(calls).toBe(1);
		expect([...hosts.current()]).toEqual(["host1.ts.net"]);
	});

	it("holds no hosts when Tailscale is not running", async () => {
		const hosts = new TailnetHosts(async () => ({ kind: "not-running", state: "Stopped" }));
		expect((await hosts.detect()).kind).toBe("not-running");
		expect(hosts.current().size).toBe(0);
	});

	it("never rejects, even when detection does", async () => {
		const hosts = new TailnetHosts(() => Promise.reject(new Error("boom")));
		expect((await hosts.detect()).kind).toBe("failed");
		expect(hosts.current().size).toBe(0);
	});

	it("holds the MagicDNS name of a running detection, lower-cased", async () => {
		const hosts = new TailnetHosts(async () => ({ ...running([]), dnsName: "Box.Tail1.ts.net" }));
		expect(hosts.dnsName()).toBeUndefined();
		await hosts.detect();
		expect(hosts.dnsName()).toBe("box.tail1.ts.net");
	});

	it("refresh detects again at most once every 30 seconds, sharing a run in flight", async () => {
		const clock = { now: 0 };
		let calls = 0;
		const hosts = new TailnetHosts(
			async () => {
				calls += 1;
				return running([`host${calls}.ts.net`]);
			},
			() => clock.now,
		);
		await hosts.refresh();
		expect(calls).toBe(1);
		const before = hosts.current();
		await hosts.refresh();
		clock.now = 29_999;
		await hosts.refresh();
		expect(calls).toBe(1);
		clock.now = 30_000;
		await Promise.all([hosts.refresh(), hosts.refresh(), hosts.refresh()]);
		expect(calls).toBe(2);
		expect([...hosts.current()]).toEqual(["host2.ts.net"]);
		expect(hosts.current()).not.toBe(before);
		// detect still resolves with the first result.
		expect((await hosts.detect()).kind).toBe("running");
		expect(calls).toBe(2);
	});

	it("refresh retries a failed detection after 5 seconds", async () => {
		const clock = { now: 0 };
		let calls = 0;
		const hosts = new TailnetHosts(
			async () => {
				calls += 1;
				if (calls === 1) return { kind: "failed", message: "did not finish within 2 s" };
				return running(["box.ts.net"]);
			},
			() => clock.now,
		);
		expect((await hosts.detect()).kind).toBe("failed");
		clock.now = 4999;
		await hosts.refresh();
		expect(calls).toBe(1);
		clock.now = 5000;
		await hosts.refresh();
		expect(calls).toBe(2);
		expect([...hosts.current()]).toEqual(["box.ts.net"]);
		// Succeeded: back to 30 seconds.
		clock.now = 10_000;
		await hosts.refresh();
		expect(calls).toBe(2);
	});

	it("keeps the same set when a refresh finds the same hosts", async () => {
		const clock = { now: 0 };
		const hosts = new TailnetHosts(
			async () => running(["box.ts.net"]),
			() => clock.now,
		);
		await hosts.detect();
		const first = hosts.current();
		clock.now = 60_000;
		await hosts.refresh();
		expect(hosts.current()).toBe(first);
	});
});
