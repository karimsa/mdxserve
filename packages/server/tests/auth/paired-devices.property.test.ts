import { expect, it } from "vitest";
import { array, assert, integer, nat, oneof, asyncProperty, record, constant } from "fast-check";
import { testAuth } from "../helpers/auth.js";
import {
	MAX_PAIRED_DEVICES,
	MAX_PENDING_PAIRINGS,
	REFRESH_RETRY_GRACE_SECONDS,
} from "../../src/auth/policy.js";

type Step =
	| { kind: "create" }
	| { kind: "redeem"; pick: number }
	| { kind: "refresh"; pick: number }
	| { kind: "reuse"; pick: number }
	| { kind: "end"; pick: number }
	| { kind: "clock"; seconds: number };

const step = oneof(
	constant<Step>({ kind: "create" }),
	record({ kind: constant("redeem" as const), pick: nat() }),
	record({ kind: constant("refresh" as const), pick: nat() }),
	record({ kind: constant("reuse" as const), pick: nat() }),
	record({ kind: constant("end" as const), pick: nat() }),
	record({ kind: constant("clock" as const), seconds: integer({ min: 1, max: 400_000 }) }),
);

interface Device {
	pairedDeviceId: string;
	authToken: string;
	refreshToken: string;
	/** Refresh tokens a refresh replaced, with when. */
	replaced: Array<{ token: string; at: number }>;
}

it("a code redeems at most once and never after its window; a replaced refresh token never works outside its grace and ends the paired device; an ended paired device never authenticates again", async () => {
	await assert(
		asyncProperty(array(step, { maxLength: 60 }), async (steps) => {
			const { auth, clock } = testAuth();
			const codes: Array<{ code: string; pairedDeviceId: string; issuedAt: number }> = [];
			const redeemedCodes = new Set<string>();
			const devices: Device[] = [];
			const ended = new Set<string>();
			auth.onPairedDeviceEnded((id) => ended.add(id));
			for (const current of steps) {
				if (current.kind === "create") {
					const created = auth.createPairing();
					if (created.kind === "ok") codes.push({ ...created, issuedAt: clock.now() });
				} else if (current.kind === "redeem" && codes.length > 0) {
					const link = codes[current.pick % codes.length];
					const result = await auth.redeem({ code: link.code, transport: "body" });
					if (result.kind === "ok") {
						expect(redeemedCodes.has(link.code)).toBe(false);
						expect(clock.now() - link.issuedAt).toBeLessThan(600);
						redeemedCodes.add(link.code);
						devices.push({ ...result, replaced: [] });
					}
				} else if (current.kind === "refresh" && devices.length > 0) {
					const device = devices[current.pick % devices.length];
					const result = await auth.refresh(device.refreshToken);
					if (result.kind === "ok") {
						expect(ended.has(device.pairedDeviceId)).toBe(false);
						device.replaced.push({ token: device.refreshToken, at: clock.now() });
						device.authToken = result.authToken;
						device.refreshToken = result.refreshToken;
					}
				} else if (current.kind === "reuse" && devices.length > 0) {
					const device = devices[current.pick % devices.length];
					const old = device.replaced.at(-1 - (current.pick % Math.max(1, device.replaced.length)));
					if (old) {
						const latest = old === device.replaced.at(-1);
						const result = await auth.refresh(old.token);
						if (!latest || clock.now() >= old.at + REFRESH_RETRY_GRACE_SECONDS) {
							// Replaced and outside its grace: refused, and the paired device is over.
							expect(result.kind).toBe("unauthorized");
							const caller = await auth.authenticate(
								{ token: device.authToken, via: "header" },
								{ sameMachine: false },
							);
							expect(caller.kind).toBe("anonymous");
						}
						if (result.kind === "ok") {
							device.authToken = result.authToken;
							device.refreshToken = result.refreshToken;
						}
					}
				} else if (current.kind === "end" && devices.length > 0) {
					auth.end(devices[current.pick % devices.length].pairedDeviceId);
				} else if (current.kind === "clock") {
					clock.advance(current.seconds);
				}
				for (const device of devices) {
					const caller = await auth.authenticate(
						{ token: device.authToken, via: "header" },
						{ sameMachine: false },
					);
					if (ended.has(device.pairedDeviceId)) expect(caller.kind).toBe("anonymous");
				}
				const list = auth.list();
				expect(
					list.filter((pairedDevice) => pairedDevice.state === "pending").length,
				).toBeLessThanOrEqual(MAX_PENDING_PAIRINGS);
				expect(
					list.filter((pairedDevice) => pairedDevice.state === "active").length,
				).toBeLessThanOrEqual(MAX_PAIRED_DEVICES);
				for (const pairedDevice of list)
					expect(pairedDevice.refreshExpiresAt).toBeGreaterThan(clock.now());
			}
		}),
		{ numRuns: 150 },
	);
});

it("ends the paired device when the token a refresh replaced comes back after its grace (R5)", async () => {
	await assert(
		asyncProperty(integer({ min: REFRESH_RETRY_GRACE_SECONDS, max: 86_400 }), async (late) => {
			const { auth, clock } = testAuth();
			const ended: string[] = [];
			auth.onPairedDeviceEnded((id) => ended.push(id));
			const pairing = auth.createPairing();
			if (pairing.kind !== "ok") throw new Error();
			const first = await auth.redeem({ code: pairing.code, transport: "body" });
			if (first.kind !== "ok") throw new Error();
			const rotated = await auth.refresh(first.refreshToken);
			if (rotated.kind !== "ok") throw new Error();
			clock.advance(late);
			expect((await auth.refresh(first.refreshToken)).kind).toBe("unauthorized");
			expect(ended).toEqual([first.pairedDeviceId]);
			expect((await auth.refresh(rotated.refreshToken)).kind).toBe("unauthorized");
			expect(auth.list()).toEqual([]);
		}),
		{ numRuns: 40 },
	);
});
