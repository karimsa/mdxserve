import { expect, it } from "vitest";
import {
	array,
	assert,
	constantFrom,
	integer,
	nat,
	oneof,
	asyncProperty,
	record,
	constant,
} from "fast-check";
import { pairDevice, testAuth } from "../helpers/auth.js";
import { MAX_ACTIVE_SESSIONS, MAX_PENDING_PAIRINGS } from "../../src/auth/policy.js";

type Step =
	| { kind: "create" }
	| { kind: "redeem"; pick: number }
	| { kind: "refresh"; pick: number }
	| { kind: "end"; pick: number }
	| { kind: "clock"; seconds: number };

const step = oneof(
	constant<Step>({ kind: "create" }),
	record({ kind: constant("redeem" as const), pick: nat() }),
	record({ kind: constant("refresh" as const), pick: nat() }),
	record({ kind: constant("end" as const), pick: nat() }),
	record({ kind: constant("clock" as const), seconds: integer({ min: 1, max: 40_000 }) }),
);

it("a pairing redeems at most once, never after its window, and an ended session never authenticates again", async () => {
	await assert(
		asyncProperty(
			array(step, { maxLength: 60 }),
			constantFrom(false, true),
			async (steps, slides) => {
				const { auth, clock } = testAuth({ slides });
				const links: Array<{
					sessionId: string;
					authToken: string;
					refreshToken: string;
					issuedAt: number;
				}> = [];
				const redeemedLinks = new Map<string, number>();
				const devices: Array<{ sessionId: string; authToken: string; refreshToken: string }> = [];
				const ended = new Set<string>();
				auth.onSessionEnded((id) => ended.add(id));
				for (const current of steps) {
					if (current.kind === "create") {
						const created = await auth.createPairing();
						if (created.kind === "ok") links.push({ ...created, issuedAt: clock.now() });
					} else if (current.kind === "redeem" && links.length > 0) {
						const link = links[current.pick % links.length];
						const result = await auth.redeem({
							authToken: link.authToken,
							refreshToken: link.refreshToken,
							transport: "body",
						});
						if (result.kind === "ok") {
							expect(redeemedLinks.has(link.sessionId)).toBe(false);
							expect(clock.now() - link.issuedAt).toBeLessThan(600);
							redeemedLinks.set(link.sessionId, clock.now());
							devices.push(result);
						}
					} else if (current.kind === "refresh" && devices.length > 0) {
						const device = devices[current.pick % devices.length];
						const result = await auth.refresh(device.refreshToken);
						if (result.kind === "ok") {
							expect(ended.has(device.sessionId)).toBe(false);
							expect(clock.now() - (redeemedLinks.get(device.sessionId) ?? 0)).toBeLessThan(
								slides ? Infinity : 86_400,
							);
							device.authToken = result.authToken;
							device.refreshToken = result.refreshToken;
						}
					} else if (current.kind === "end" && devices.length > 0) {
						auth.end(devices[current.pick % devices.length].sessionId);
					} else if (current.kind === "clock") {
						clock.advance(current.seconds);
					}
					for (const device of devices) {
						const caller = await auth.authenticate(
							{ token: device.authToken, via: "header" },
							{ sameMachine: false },
						);
						if (ended.has(device.sessionId)) expect(caller.kind).toBe("anonymous");
					}
					const list = auth.list();
					expect(list.filter((session) => session.state === "pending").length).toBeLessThanOrEqual(
						MAX_PENDING_PAIRINGS,
					);
					expect(list.filter((session) => session.state === "active").length).toBeLessThanOrEqual(
						MAX_ACTIVE_SESSIONS,
					);
					for (const session of list) expect(session.refreshExpiresAt).toBeGreaterThan(clock.now());
				}
			},
		),
		{ numRuns: 150 },
	);
});

it("a device paired once keeps working until its refresh expires, with a refresh every hour", async () => {
	const { auth, clock } = testAuth();
	const { redeemed } = await pairDevice(auth);
	let token = redeemed.authToken;
	for (let hour = 1; hour < 24; hour += 1) {
		clock.advance(3600);
		const refreshed = await auth.refresh(redeemed.refreshToken);
		if (refreshed.kind !== "ok") throw new Error(`hour ${hour}`);
		token = refreshed.authToken;
		expect((await auth.authenticate({ token, via: "cookie" }, { sameMachine: false })).kind).toBe(
			"session",
		);
	}
	clock.advance(3600);
	expect((await auth.refresh(redeemed.refreshToken)).kind).toBe("unauthorized");
});
