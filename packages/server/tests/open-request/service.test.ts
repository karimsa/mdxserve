import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { OpenRequestService } from "../../src/open-request/service.js";
import type { PairedDeviceSummary } from "../../src/auth/service.js";
import type { PermissionMode } from "../../src/servers/bind-host.js";
import { device, fakeConnections, makeRoot } from "./fixture.js";

const PHONE = device("PhonePhonePhone1", "iPhone");
const CHROME = device("ChromeChromeChr1", "Chrome on Mac", { here: true });
const SAFARI = device("SafariSafariSaf1", "Safari on Mac", { here: true });

let fixture: Awaited<ReturnType<typeof makeRoot>>;
beforeAll(async () => {
	fixture = await makeRoot();
});
afterAll(() => fixture.cleanup());

function service(
	devices: PairedDeviceSummary[],
	connections = fakeConnections(),
	permissions: PermissionMode = "full",
) {
	return new OpenRequestService(
		fixture.roots,
		fixture.docs,
		{ list: () => devices },
		connections,
		permissions,
	);
}

describe("OpenRequestService.open: the path", () => {
	it("refuses a path in no root (S2)", async () => {
		const connections = fakeConnections({ [CHROME.id]: "ready" });
		const away = path.join(fixture.outside, "away.md");
		expect(await service([CHROME], connections).open({ path: away })).toEqual({
			kind: "not-in-root",
			path: away,
		});
		expect(connections.sent).toEqual([]);
	});

	it("refuses a path that is not an existing .md or .mdx file (S3)", async () => {
		for (const name of ["plan.png", "missing.md", "."]) {
			const target = path.join(fixture.root, name);
			expect(await service([CHROME]).open({ path: target })).toEqual({
				kind: "not-a-document",
				path: target,
			});
		}
	});

	it("refuses a document the permission mode hides (S4)", async () => {
		const hidden = path.join(fixture.root, ".notes", "plan.md");
		for (const mode of ["full", "restricted"] as const) {
			expect(await service([CHROME], fakeConnections(), mode).open({ path: hidden })).toEqual({
				kind: "hidden",
				path: hidden,
			});
		}
	});

	it("accepts a path that reaches a root through a link, and sends the path in the root", async () => {
		const connections = fakeConnections({ [CHROME.id]: "ready" });
		const real = path.join(fixture.root, "plan.md");
		for (const target of [real, path.join(fixture.outside, "link.md")]) {
			expect(await service([CHROME], connections).open({ path: target })).toEqual({
				kind: "ok",
				result: "opened",
				label: "Chrome on Mac",
				path: real,
			});
		}
		expect(connections.sent).toEqual([
			{ id: CHROME.id, path: real },
			{ id: CHROME.id, path: real },
		]);
	});
});

describe("OpenRequestService.open: the device", () => {
	const plan = () => path.join(fixture.root, "plan.md");

	it("chooses the one paired device on this computer, connected or not (S8)", async () => {
		expect(await service([PHONE, CHROME]).open({ path: plan() })).toEqual({
			kind: "not-connected",
			label: "Chrome on Mac",
			path: plan(),
			thisComputer: { origin: "http://localhost:4040", browser: "chrome" },
		});
	});

	it("refuses when no paired device is on this computer (S9)", async () => {
		expect(await service([PHONE]).open({ path: plan() })).toEqual({ kind: "no-device" });
		// A pairing still waiting is no device.
		const waiting = device("WaitingWaiting01", "New device", { here: true, state: "pending" });
		expect(await service([waiting]).open({ path: plan() })).toEqual({ kind: "no-device" });
	});

	it("refuses when several are, listing them (S10)", async () => {
		const connections = fakeConnections({ [CHROME.id]: "ready", [SAFARI.id]: "ready" });
		expect(await service([CHROME, PHONE, SAFARI], connections).open({ path: plan() })).toEqual({
			kind: "several-devices",
			devices: [
				{ id: CHROME.id, label: "Chrome on Mac" },
				{ id: SAFARI.id, label: "Safari on Mac" },
			],
		});
		expect(connections.sent).toEqual([]);
	});

	it("takes the named device, and refuses an id that is not a paired device", async () => {
		const connections = fakeConnections({ [PHONE.id]: "ready" }, "asked");
		expect(
			await service([PHONE, CHROME, SAFARI], connections).open({
				path: plan(),
				deviceId: PHONE.id,
			}),
		).toEqual({ kind: "ok", result: "asked", label: "iPhone", path: plan() });
		expect(
			await service([PHONE], connections).open({ path: plan(), deviceId: "NobodyNobodyNob1" }),
		).toEqual({ kind: "unknown-device", deviceId: "NobodyNobodyNob1" });
	});

	it("says a device elsewhere is not connected, without where to open it (U7)", async () => {
		expect(await service([PHONE]).open({ path: plan(), deviceId: PHONE.id })).toEqual({
			kind: "not-connected",
			label: "iPhone",
			path: plan(),
		});
	});

	it("refuses a device too old to open documents without sending (S13)", async () => {
		const connections = fakeConnections({ [CHROME.id]: "too-old" });
		expect(await service([CHROME], connections).open({ path: plan() })).toEqual({
			kind: "too-old",
			label: "Chrome on Mac",
		});
		expect(connections.sent).toEqual([]);
	});

	it("reports a device that did not answer", async () => {
		const connections = fakeConnections({ [CHROME.id]: "ready" }, "no-answer");
		expect(await service([CHROME], connections).open({ path: plan() })).toEqual({
			kind: "no-answer",
			label: "Chrome on Mac",
		});
	});

	it("checks the path before the device", async () => {
		expect(
			await service([]).open({ path: path.join(fixture.root, "plan.png"), deviceId: PHONE.id }),
		).toMatchObject({ kind: "not-a-document" });
	});
});
