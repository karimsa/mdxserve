import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { HostCheckService } from "../../src/host-check/service.js";
import { parseHost } from "../../src/host-check/host-header.js";
import { interfaces, SERVER_ID } from "./fixtures.js";

describe("HostCheckService properties", () => {
	it("never rejects, never allows a header it cannot parse, and asks Tailscale at most once per miss", async () => {
		await fc.assert(
			fc.asyncProperty(
				fc.array(fc.option(fc.string({ maxLength: 30 }), { nil: undefined }), { maxLength: 20 }),
				async (headers) => {
					let refreshes = 0;
					const hosts = new HostCheckService({
						bindHost: "0.0.0.0",
						listenAddress: () => "0.0.0.0",
						interfaces: () => interfaces,
						machineHostname: () => "box",
						serverId: SERVER_ID,
						tailnet: {
							current: () => new Set(),
							dnsName: () => undefined,
							refresh: async () => {
								refreshes += 1;
							},
						},
						allowHosts: [],
					});
					let misses = 0;
					for (const host of headers) {
						const result = await hosts.check({
							host,
							localAddress: "192.168.1.5",
							localPort: 4040,
							remoteAddress: "192.168.1.20",
						});
						if (result.kind === "refused") {
							misses += 1;
							expect(result.message.length).toBeGreaterThan(0);
						}
						if (host === undefined || parseHost(host) === undefined) {
							expect(result.kind).toBe("refused");
						}
					}
					expect(refreshes).toBeLessThanOrEqual(misses);
				},
			),
			{ numRuns: 200 },
		);
	});
});
