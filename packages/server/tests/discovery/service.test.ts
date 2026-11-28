import type { NetworkInterfaceInfo } from "node:os";
import { describe, expect, it } from "vitest";
import type { AdvertInput } from "../../src/discovery/advert.js";
import { DiscoveryService, type AdvertPublisher } from "../../src/discovery/service.js";
import { ID } from "./fixtures.js";

const en0: NetworkInterfaceInfo = {
	address: "192.168.1.10",
	netmask: "255.255.255.0",
	family: "IPv4",
	mac: "00:00:00:00:00:00",
	internal: false,
	cidr: "192.168.1.10/24",
};

function input(overrides: Partial<AdvertInput> = {}): AdvertInput {
	return {
		identity: { id: ID, name: "box" },
		boundHost: "0.0.0.0",
		port: 4040,
		tailnetAddresses: [],
		interfaces: { en0: [en0] },
		...overrides,
	};
}

function fakePublisher(fail: Partial<Record<"publish" | "update" | "stop", boolean>> = {}) {
	const calls: string[] = [];
	const publisher: AdvertPublisher = {
		async publish(advert) {
			calls.push(`publish ${advert.port}`);
			if (fail.publish) throw new Error("bind EADDRINUSE");
			return { instanceName: `${advert.instanceName} (2)` };
		},
		async update(advert) {
			calls.push(`update ${advert.port}`);
			if (fail.update) throw new Error("send failed");
		},
		async stop() {
			calls.push("stop");
			if (fail.stop) throw new Error("close failed");
		},
	};
	return { publisher, calls };
}

describe("DiscoveryService", () => {
	it("publishes, reports the name it got, and does nothing for the same input again", async () => {
		const { publisher, calls } = fakePublisher();
		const service = new DiscoveryService(publisher);
		const first = await service.sync(input());
		expect(first).toMatchObject({ kind: "published", instanceName: "box (2)" });
		expect(await service.sync(input())).toEqual({ kind: "unchanged" });
		expect(calls).toEqual(["publish 4040"]);
	});

	it("updates when the advert changes and withdraws when there is nothing to advertise", async () => {
		const { publisher, calls } = fakePublisher();
		const service = new DiscoveryService(publisher);
		await service.sync(input());
		expect((await service.sync(input({ port: 5050 }))).kind).toBe("updated");
		expect(await service.sync(input({ boundHost: "127.0.0.1" }))).toEqual({ kind: "withdrawn" });
		expect(calls).toEqual(["publish 4040", "update 5050", "stop"]);
	});

	it("never opens a publisher for a loopback server without a tailnet address", async () => {
		const { publisher, calls } = fakePublisher();
		const service = new DiscoveryService(publisher);
		expect(await service.sync(input({ boundHost: "127.0.0.1" }))).toEqual({
			kind: "none",
			reason: "loopback-only",
		});
		expect(await service.stop()).toEqual({ kind: "none", reason: "stopped" });
		expect(calls).toEqual([]);
	});

	it("turns a rejecting publisher into a failed result and does not retry the same advert (D12)", async () => {
		const { publisher, calls } = fakePublisher({ publish: true });
		const service = new DiscoveryService(publisher);
		expect(await service.sync(input())).toEqual({ kind: "failed", message: "bind EADDRINUSE" });
		expect(await service.sync(input())).toEqual({ kind: "unchanged" });
		expect((await service.sync(input({ port: 5050 }))).kind).toBe("failed");
		expect(calls).toEqual(["publish 4040", "publish 5050"]);
	});

	it("describes a thrown value that cannot even be turned into a string", async () => {
		const strange = Object.create(null) as object;
		const publisher: AdvertPublisher = {
			publish: async () => Promise.reject(strange),
			update: async () => undefined,
			stop: async () => undefined,
		};
		expect(await new DiscoveryService(publisher).sync(input())).toEqual({
			kind: "failed",
			message: "an unknown error",
		});
	});

	it("stops for good: the advert is withdrawn and later syncs do nothing", async () => {
		const { publisher, calls } = fakePublisher();
		const service = new DiscoveryService(publisher);
		await service.sync(input());
		expect(await service.stop()).toEqual({ kind: "withdrawn" });
		expect(await service.sync(input({ port: 5050 }))).toEqual({ kind: "none", reason: "stopped" });
		expect(calls).toEqual(["publish 4040", "stop"]);
	});

	it("runs overlapping calls one at a time", async () => {
		const { publisher, calls } = fakePublisher();
		const service = new DiscoveryService(publisher);
		const results = await Promise.all([
			service.sync(input()),
			service.sync(input({ port: 5050 })),
			service.stop(),
		]);
		expect(results.map((result) => result.kind)).toEqual(["published", "updated", "withdrawn"]);
		expect(calls).toEqual(["publish 4040", "update 5050", "stop"]);
	});
});
