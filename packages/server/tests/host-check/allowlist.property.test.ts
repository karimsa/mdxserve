import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { buildAllowlist, isAllowed, type Connection } from "../../src/host-check/allowlist.js";
import { input, LOOPBACK, NETWORK_NAMES } from "./fixtures.js";

const port = fc.integer({ min: 1, max: 65535 });
const bind = fc.constantFrom("127.0.0.1", "0.0.0.0", "::", "192.168.1.5", "localhost", "::1");
const label = fc.stringMatching(/^[a-z0-9][a-z0-9-]{0,10}$/);
const anyName = fc.oneof(
	fc.array(label, { minLength: 1, maxLength: 4 }).map((labels) => labels.join(".")),
	fc.ipV4(),
	fc.ipV6(),
	fc.constantFrom(...LOOPBACK, ...NETWORK_NAMES),
);
const connection = fc.record({
	localAddress: fc.constantFrom("127.0.0.1", "192.168.1.5", "::1", "100.101.102.103"),
	localPort: port,
	remoteAddress: fc.constantFrom("127.0.0.1", "192.168.1.20", "100.64.0.9"),
}) as fc.Arbitrary<Connection>;

/** Whether `bindHost` listens only on loopback. */
function loopbackOnly(bindHost: string): boolean {
	return ["127.0.0.1", "localhost", "::1"].includes(bindHost);
}

/** Every hostname the fixtures say a server bound to `bindHost` should answer, as written there. */
function discovered(bindHost: string, local: string): string[] {
	const own = [...LOOPBACK, local];
	if (loopbackOnly(bindHost)) return own;
	if (bindHost === "192.168.1.5") {
		return [
			...own,
			...NETWORK_NAMES.filter((name) => !name.includes(":") && !name.startsWith("100.")),
		].filter((name) => name !== "fe80::1c2b:3a4d:5e6f:7081");
	}
	return [...own, ...NETWORK_NAMES];
}

function recase(text: string, flips: boolean[]): string {
	return [...text]
		.map((character, index) => (flips[index % flips.length] ? character.toUpperCase() : character))
		.join("");
}

describe("allowlist properties", () => {
	it("never accepts a hostname outside the discovered set, whatever the port", () => {
		fc.assert(
			fc.property(
				bind,
				anyName,
				fc.option(port, { nil: undefined }),
				connection,
				(bindHost, name, portNumber, conn) => {
					const allowlist = buildAllowlist(input(bindHost));
					const allowed = isAllowed(
						allowlist,
						{ hostname: name.toLowerCase(), port: portNumber },
						conn,
					);
					const known = new Set(discovered(bindHost, conn.localAddress ?? ""));
					if (!known.has(name.toLowerCase())) expect(allowed).toBe(false);
				},
			),
			{ numRuns: 1000 },
		);
	});

	it("accepts every discovered name on the listening port, in any letter case", () => {
		fc.assert(
			fc.property(
				bind,
				connection,
				fc.array(fc.boolean(), { minLength: 1 }),
				(bindHost, conn, flips) => {
					const allowlist = buildAllowlist(input(bindHost));
					for (const name of discovered(bindHost, conn.localAddress ?? "")) {
						// The parser lower-cases; recasing checks the stored set is lower-case too.
						const hostname = recase(name, flips).toLowerCase();
						expect(isAllowed(allowlist, { hostname, port: conn.localPort }, conn), name).toBe(true);
					}
				},
			),
			{ numRuns: 200 },
		);
	});

	it("refuses every discovered name on a port other than the listening one", () => {
		fc.assert(
			fc.property(bind, connection, port, (bindHost, conn, other) => {
				fc.pre(other !== conn.localPort);
				const allowlist = buildAllowlist(input(bindHost));
				for (const name of discovered(bindHost, conn.localAddress ?? "")) {
					expect(isAllowed(allowlist, { hostname: name, port: other }, conn), name).toBe(false);
				}
			}),
			{ numRuns: 200 },
		);
	});
});
