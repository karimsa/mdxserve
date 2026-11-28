import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { parseHost } from "../../src/host-check/host-header.js";

const label = fc.stringMatching(/^[a-z0-9][a-z0-9-]{0,12}$/);
const name = fc.array(label, { minLength: 1, maxLength: 4 }).map((labels) => labels.join("."));
const port = fc.integer({ min: 1, max: 65535 });

/** Each character upper- or lower-cased by `flips`. */
function recase(text: string, flips: boolean[]): string {
	return [...text]
		.map((character, index) => (flips[index % flips.length] ? character.toUpperCase() : character))
		.join("");
}

describe("parseHost properties", () => {
	it("round-trips name[:port] in any letter case", () => {
		fc.assert(
			fc.property(
				name,
				fc.option(port, { nil: undefined }),
				fc.array(fc.boolean(), { minLength: 1 }),
				(hostname, portNumber, flips) => {
					const text = portNumber === undefined ? hostname : `${hostname}:${portNumber}`;
					expect(parseHost(recase(text, flips))).toEqual({ hostname, port: portNumber });
				},
			),
			{ numRuns: 300 },
		);
	});

	it("never throws, and whatever it accepts has a lower-case hostname without whitespace and a valid port", () => {
		fc.assert(
			fc.property(fc.string({ maxLength: 40 }), (value) => {
				const parsed = parseHost(value);
				if (parsed === undefined) return;
				expect(parsed.hostname).toBe(parsed.hostname.toLowerCase());
				expect(parsed.hostname).not.toMatch(/[\s/@]/);
				if (parsed.port !== undefined) {
					expect(parsed.port).toBeGreaterThanOrEqual(1);
					expect(parsed.port).toBeLessThanOrEqual(65535);
				}
			}),
			{ numRuns: 1000 },
		);
	});
});
