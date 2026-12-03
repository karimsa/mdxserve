import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { OpenRequestService } from "../../src/open-request/service.js";
import { device, fakeConnections, makeRoot } from "./fixture.js";

const PROPERTY_TIMEOUT_MS = 30000;

let fixture: Awaited<ReturnType<typeof makeRoot>>;
beforeAll(async () => {
	fixture = await makeRoot();
});
afterAll(() => fixture.cleanup());

const IDS = ["AAAAAAAAAAAAAAAA", "BBBBBBBBBBBBBBBB", "CCCCCCCCCCCCCCCC", "DDDDDDDDDDDDDDDD"];

const devicesArb = fc.uniqueArray(
	fc.record({
		id: fc.constantFrom(...IDS),
		here: fc.boolean(),
		state: fc.constantFrom("pending" as const, "active" as const),
		presence: fc.constantFrom("none" as const, "too-old" as const, "ready" as const),
	}),
	{ maxLength: 4, selector: (entry) => entry.id },
);

const caseArb = fc.record({
	devices: devicesArb,
	target: fc.constantFrom(
		"plan.md",
		"notes.mdx",
		"plan.png",
		"missing.md",
		".notes/plan.md",
		"OUT",
	),
	deviceId: fc.option(fc.constantFrom(...IDS), { nil: undefined }),
	answer: fc.constantFrom("opened" as const, "asked" as const, "no-answer" as const),
	restricted: fc.boolean(),
});

describe("OpenRequestService.open guarantees", () => {
	it(
		"sends at most one request, only for a document to a ready device, and every refusal sends none",
		async () => {
			await fc.assert(
				fc.asyncProperty(caseArb, async (testCase) => {
					const presence = Object.fromEntries(
						testCase.devices
							.filter((entry) => entry.presence !== "none")
							.map((entry) => [entry.id, entry.presence as "too-old" | "ready"]),
					);
					const connections = fakeConnections(presence, testCase.answer);
					const summaries = testCase.devices.map((entry) =>
						device(entry.id, `Device ${entry.id[0]}`, { here: entry.here, state: entry.state }),
					);
					const service = new OpenRequestService(
						fixture.roots,
						fixture.docs,
						{ list: () => summaries },
						connections,
						testCase.restricted ? "restricted" : "full",
					);
					const target =
						testCase.target === "OUT"
							? path.join(fixture.outside, "away.md")
							: path.join(fixture.root, testCase.target);
					const result = await service.open({ path: target, deviceId: testCase.deviceId });

					expect(connections.sent.length).toBeLessThanOrEqual(1);
					const sent = connections.sent.length === 1;
					expect(sent).toBe(result.kind === "ok" || result.kind === "no-answer");
					if (sent) {
						const [request] = connections.sent;
						expect(presence[request.id]).toBe("ready");
						expect(["plan.md", "notes.mdx"]).toContain(path.relative(fixture.root, request.path));
					}

					const pathOk = ["plan.md", "notes.mdx"].includes(testCase.target);
					if (!pathOk) {
						expect(["not-in-root", "not-a-document", "hidden"]).toContain(result.kind);
						return;
					}
					const active = testCase.devices.filter((entry) => entry.state === "active");
					if (testCase.deviceId !== undefined) {
						const named = active.some((entry) => entry.id === testCase.deviceId);
						expect(result.kind === "unknown-device").toBe(!named);
						return;
					}
					const here = active.filter((entry) => entry.here);
					expect(result.kind === "no-device").toBe(here.length === 0);
					expect(result.kind === "several-devices").toBe(here.length > 1);
					if (here.length === 1 && here[0].presence === "none") {
						expect(result).toMatchObject({ kind: "not-connected", thisComputer: {} });
					}
				}),
				{ numRuns: 200 },
			);
		},
		PROPERTY_TIMEOUT_MS,
	);
});
