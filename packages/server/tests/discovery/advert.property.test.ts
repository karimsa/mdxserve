import type { NetworkInterfaceInfo } from "node:os";
import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { advertTxtSchema } from "@mdxserve/shared/discovery";
import { buildAdvert } from "../../src/discovery/advert.js";
import { advertRecords } from "../../src/discovery/responder.js";
import { encodeMessage } from "../../src/discovery/dns-message.js";

const octet = fc.nat(255);
const address = fc.tuple(octet, octet, octet, octet).map((parts) => parts.join("."));
const iface = fc
	.record({ address, internal: fc.boolean() })
	.map(({ address: value, internal }): NetworkInterfaceInfo => ({
		address: value,
		netmask: "255.255.255.0",
		family: "IPv4",
		mac: "00:00:00:00:00:00",
		internal,
		cidr: `${value}/24`,
	}));
const serverName = fc
	.string({ minLength: 1, maxLength: 63 })
	.filter((name) => Buffer.byteLength(name) <= 63);
const tailnetHost = fc
	.tuple(
		fc.stringMatching(/^[a-z][a-z0-9-]{0,20}$/),
		fc.stringMatching(/^tail[0-9a-f]{4}$/),
		fc.option(fc.integer({ min: 1, max: 65535 })),
	)
	.map(
		([machine, tailnet, port]) =>
			`https://${machine}.${tailnet}.ts.net${port === null ? "" : `:${port}`}/`,
	);

const input = fc.record({
	identity: fc.record({ id: fc.uuid(), name: serverName }),
	boundHost: fc.constantFrom("127.0.0.1", "localhost", "::1", "0.0.0.0", "::", "192.168.1.10"),
	port: fc.integer({ min: 1, max: 65535 }),
	tailnetAddresses: fc.array(fc.record({ url: tailnetHost, funnel: fc.boolean() }), {
		maxLength: 4,
	}),
	interfaces: fc.dictionary(
		fc.stringMatching(/^[a-z]{2,5}[0-9]$/),
		fc.array(iface, { maxLength: 3 }),
	),
});

describe("buildAdvert properties", () => {
	it("the TXT record holds only v, id, lan and ts, passes the shared schema and stays under 400 bytes (D5)", () => {
		fc.assert(
			fc.property(input, (generated) => {
				const plan = buildAdvert(generated);
				if (plan.kind !== "ok") return;
				expect(
					Object.keys(plan.advert.txt).every((key) => ["v", "id", "lan", "ts"].includes(key)),
				).toBe(true);
				expect(advertTxtSchema.safeParse(plan.advert.txt).success).toBe(true);
				const text = advertRecords(plan.advert, plan.advert.instanceName).text;
				const bytes = encodeMessage({
					id: 0,
					response: true,
					questions: [],
					answers: [text],
					authorities: [],
					additionals: [],
				});
				expect(bytes.length).toBeLessThan(400);
			}),
		);
	});

	it("a loopback server with no tailnet address never advertises (D6)", () => {
		fc.assert(
			fc.property(input, (generated) => {
				const loopback = ["127.0.0.1", "localhost", "::1"].includes(generated.boundHost);
				if (loopback && generated.tailnetAddresses.length === 0) {
					expect(buildAdvert(generated).kind).toBe("none");
				}
			}),
		);
	});

	it("never advertises on a loopback, Tailscale or link-local address", () => {
		fc.assert(
			fc.property(input, (generated) => {
				const plan = buildAdvert(generated);
				if (plan.kind !== "ok") return;
				for (const value of plan.advert.addresses) {
					const [first = 0, second = 0] = value.split(".").map(Number);
					expect(first === 100 && second >= 64 && second <= 127).toBe(false);
					expect(value.startsWith("169.254.")).toBe(false);
					const entry = Object.values(generated.interfaces)
						.flat()
						.find((info) => info?.address === value);
					expect(entry?.internal).toBe(false);
				}
			}),
		);
	});
});
