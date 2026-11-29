import { describe, expect, it } from "@jest/globals";
import * as fc from "fast-check";
import {
	homeDiscovery,
	HOME_DISCOVERY_START,
	type HomeDiscoveryEvent,
} from "../src/library/home-discovery";

const event: fc.Arbitrary<HomeDiscoveryEvent> = fc.oneof(
	fc.record({ kind: fc.constant("hits" as const), count: fc.integer({ min: 0, max: 3 }) }),
	fc.constant({ kind: "focus" as const }),
	fc.constant({ kind: "blur" as const }),
	fc.constant({ kind: "interact" as const }),
	fc.record({ kind: fc.constant("servers" as const), empty: fc.boolean() }),
);

describe("when the empty home jumps to the servers it found", () => {
	it("never jumps without a confirmed server, never more than once per appearance, and only while it scans", () => {
		fc.assert(
			fc.property(fc.array(event, { maxLength: 40 }), (events) => {
				let state = HOME_DISCOVERY_START;
				let jumpsThisAppearance = 0;
				let wasEmpty = state.empty;
				for (const next of events) {
					const scanning = state.scanning;
					const result = homeDiscovery(state, next);
					// A new appearance: the list was emptied after holding a server.
					if (next.kind === "servers" && next.empty && !wasEmpty) jumpsThisAppearance = 0;
					if (next.kind === "servers") wasEmpty = next.empty;
					if (result.jump) {
						expect(next.kind).toBe("hits");
						expect(next.kind === "hits" && next.count > 0).toBe(true);
						expect(scanning).toBe(true);
						jumpsThisAppearance += 1;
						expect(jumpsThisAppearance).toBe(1);
					}
					// It scans only while focused, empty, and not yet jumped or tapped.
					if (result.state.scanning) {
						expect(result.state.focused && result.state.empty).toBe(true);
					}
					state = result.state;
				}
			}),
			{ numRuns: 500 },
		);
	});

	it("jumps on the first confirmed server, stays put after Back, and lets a tap win", () => {
		let { state } = homeDiscovery(HOME_DISCOVERY_START, { kind: "hits", count: 0 });
		expect(state.scanning).toBe(true);
		const first = homeDiscovery(state, { kind: "hits", count: 1 });
		expect(first.jump).toBe(true);
		state = homeDiscovery(homeDiscovery(first.state, { kind: "blur" }).state, {
			kind: "focus",
		}).state;
		expect(state.scanning).toBe(false);
		expect(homeDiscovery(state, { kind: "hits", count: 1 }).jump).toBe(false);

		const tapped = homeDiscovery(HOME_DISCOVERY_START, { kind: "interact" }).state;
		expect(tapped.scanning).toBe(false);
		expect(homeDiscovery(tapped, { kind: "hits", count: 2 }).jump).toBe(false);
	});

	it("arms again once the last server is removed, and stops while a server is saved", () => {
		let { state } = homeDiscovery(HOME_DISCOVERY_START, { kind: "hits", count: 1 });
		state = homeDiscovery(state, { kind: "servers", empty: false }).state;
		expect(state.scanning).toBe(false);
		state = homeDiscovery(state, { kind: "servers", empty: true }).state;
		expect(state.scanning).toBe(true);
		expect(homeDiscovery(state, { kind: "hits", count: 1 }).jump).toBe(true);
	});
});
