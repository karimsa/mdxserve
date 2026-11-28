import type { NetworkInterfaceInfo } from "node:os";
import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { buildAdvert, type Advert, type AdvertInput } from "../../src/discovery/advert.js";
import { DiscoveryService, type AdvertPublisher } from "../../src/discovery/service.js";
import { ID } from "./fixtures.js";

function en0(address: string): NetworkInterfaceInfo {
	return {
		address,
		netmask: "255.255.255.0",
		family: "IPv4",
		mac: "00:00:00:00:00:00",
		internal: false,
		cidr: `${address}/24`,
	};
}

const input: fc.Arbitrary<AdvertInput> = fc.record({
	identity: fc.constant({ id: ID, name: "box" }),
	boundHost: fc.constantFrom("127.0.0.1", "0.0.0.0"),
	port: fc.constantFrom(4040, 5050),
	tailnetAddresses: fc.constantFrom([], [{ url: "https://box.tail1234.ts.net/", funnel: false }]),
	interfaces: fc.constantFrom({}, { en0: [en0("192.168.1.10")] }, { en0: [en0("10.0.0.5")] }),
});

const step = fc.record({ input, fails: fc.boolean() });

describe("DiscoveryService properties", () => {
	it("after any sequence of syncs, what is out is the last advert that went out, or nothing when the plan is none", async () => {
		await fc.assert(
			fc.asyncProperty(fc.array(step, { minLength: 1, maxLength: 8 }), async (steps) => {
				let out: Advert | undefined;
				let failNext = false;
				const publisher: AdvertPublisher = {
					async publish(advert) {
						if (failNext) throw new Error("no");
						out = advert;
						return { instanceName: advert.instanceName };
					},
					async update(advert) {
						if (failNext) throw new Error("no");
						out = advert;
					},
					async stop() {
						out = undefined;
					},
				};
				const service = new DiscoveryService(publisher);
				for (const { input: next, fails } of steps) {
					failNext = fails;
					const result = await service.sync(next);
					expect(["published", "updated", "unchanged", "withdrawn", "none", "failed"]).toContain(
						result.kind,
					);
					const plan = buildAdvert(next);
					if (plan.kind === "none") expect(out).toBeUndefined();
					if (result.kind === "published" || result.kind === "updated")
						expect(out).toEqual(plan.kind === "ok" ? plan.advert : undefined);
				}
				await service.stop();
				expect(out).toBeUndefined();
			}),
		);
	});

	it("never throws, whatever the publisher throws", async () => {
		await fc.assert(
			fc.asyncProperty(
				fc.array(input, { minLength: 1, maxLength: 5 }),
				fc.anything(),
				async (inputs, thrown) => {
					const publisher: AdvertPublisher = {
						publish: async () => {
							throw thrown;
						},
						update: async () => {
							throw thrown;
						},
						stop: async () => {
							throw thrown;
						},
					};
					const service = new DiscoveryService(publisher);
					for (const next of inputs) await expect(service.sync(next)).resolves.toBeDefined();
					await expect(service.stop()).resolves.toBeDefined();
				},
			),
		);
	});
});
