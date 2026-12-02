import { describe, expect, it } from "vitest";
import { runDevices, runUnpair } from "../../src/cli/devices.js";
import { runRotateKey } from "../../src/cli/rotate-key.js";

/** A server lock nobody else holds, recording whether it was released. */
function freeLock() {
	const lock = {
		held: false,
		acquire: () => ((lock.held = true), { kind: "ok" as const }),
		release: () => {
			lock.held = false;
		},
	};
	return lock;
}
import { fakeLiveServer } from "../helpers/remote.js";
import { TEST_IDENTITY } from "../helpers/server-info.js";

const SESSION = {
	id: "AAAAAAAAAAAAAAAA",
	label: "Safari on iPhone",
	state: "active" as const,
	createdAt: "2026-11-28T10:00:00.000Z",
	redeemedAt: "2026-11-28T10:01:00.000Z",
	redeemedFrom: "100.101.4.7",
	refreshExpiresAt: "2026-11-29T10:01:00.000Z",
};

describe("mdxserve devices list", () => {
	it("prints a table of paired devices, and JSON with --json", async () => {
		const server = fakeLiveServer({
			remote: { listSessions: async () => ({ kind: "ok", value: { sessions: [SESSION] } }) },
		});
		const table = await runDevices({}, { server });
		expect(table.stdout[0]).toMatch(
			/^ID\s+DEVICE\s+STATE\s+PAIRED\s+LAST REFRESH\s+EXPIRES\s+FROM$/,
		);
		expect(table.stdout[1]).toContain("AAAAAAAAAAAAAAAA  Safari on iPhone  paired");
		expect(table.stdout[1]).toContain("100.101.4.7");
		expect(JSON.parse((await runDevices({ json: true }, { server })).stdout[0])).toEqual({
			sessions: [SESSION],
		});
	});

	it("says when nothing is paired, when the server needs no pairing and when none runs", async () => {
		const empty = fakeLiveServer({
			remote: { listSessions: async () => ({ kind: "ok", value: { sessions: [] } }) },
		});
		expect((await runDevices({}, { server: empty })).stdout).toEqual([
			"No paired devices. Pair one with: mdxserve pair",
		]);
		const none = fakeLiveServer({
			remote: {
				listSessions: async () => ({ kind: "error", message: "this server runs with --auth none" }),
			},
		});
		expect((await runDevices({}, { server: none })).stderr[0]).toContain(
			"--auth none, so nothing is paired",
		);
		expect((await runDevices({}, { server: fakeLiveServer({ running: false }) })).exitCode).toBe(1);
	});
});

describe("mdxserve devices unpair", () => {
	it("ends the named paired devices and reports ids that were not paired", async () => {
		const asked: unknown[] = [];
		const server = fakeLiveServer({
			remote: {
				revokeSessions: async (target) => {
					asked.push(target);
					return { kind: "ok", value: { ended: ["AAAAAAAAAAAAAAAA"] } };
				},
			},
		});
		const outcome = await runUnpair(["AAAAAAAAAAAAAAAA", "BBBBBBBBBBBBBBBB"], {}, { server });
		expect(outcome).toEqual({
			exitCode: 1,
			stdout: ["Unpaired AAAAAAAAAAAAAAAA"],
			stderr: ["mdxserve: no paired device BBBBBBBBBBBBBBBB"],
		});
		expect((await runUnpair([], { all: true }, { server })).exitCode).toBe(0);
		expect(asked).toEqual([{ ids: ["AAAAAAAAAAAAAAAA", "BBBBBBBBBBBBBBBB"] }, { all: true }]);
	});

	it("needs ids or --all, not both, and refuses a malformed id before asking", async () => {
		const server = fakeLiveServer();
		expect((await runUnpair([], {}, { server })).exitCode).toBe(1);
		expect((await runUnpair(["AAAAAAAAAAAAAAAA"], { all: true }, { server })).exitCode).toBe(1);
		expect((await runUnpair(["nope"], {}, { server })).stderr[0]).toContain(
			"not a device id: nope",
		);
	});
});

describe("mdxserve devices rotate-key", () => {
	const info = { ...TEST_IDENTITY, treeSchemaVersion: 1, tailnetUrls: [] };

	it("asks a running jwt server to rotate, so it drops every paired device itself", async () => {
		let offline = 0;
		const server = fakeLiveServer({
			remote: {
				serverInfo: async () => ({ kind: "ok", value: { ...info, auth: "jwt" } }),
				rotateSigningKey: async () => ({ kind: "ok", value: { keyId: "newkey12" } }),
			},
		});
		const outcome = await runRotateKey({
			server,
			lock: freeLock(),
			offline: async () => ((offline += 1), { kind: "ok", keyId: "x" }),
		});
		expect(outcome.stdout).toEqual([
			"New signing key newkey12. Every device and browser must pair again: mdxserve pair",
		]);
		expect(offline).toBe(0);
	});

	it("rotates offline only while holding the server lock, so a starting server cannot load the old key", async () => {
		let rotated = 0;
		const offline = async () => ((rotated += 1), { kind: "ok" as const, keyId: "offline1" });
		const starting = { acquire: () => ({ kind: "held" as const, pid: 4242 }), release: () => {} };
		const outcome = await runRotateKey({
			server: fakeLiveServer({ running: false }),
			lock: starting,
			offline,
		});
		expect(outcome.exitCode).toBe(1);
		expect(outcome.stderr[0]).toContain("4242");
		expect(rotated).toBe(0);
		const lock = freeLock();
		let heldDuring = false;
		await runRotateKey({
			server: fakeLiveServer({ running: false }),
			lock,
			offline: async () => ((heldDuring = lock.held), { kind: "ok", keyId: "k" }),
		});
		expect(heldDuring).toBe(true);
		expect(lock.held).toBe(false);
	});

	it("rotates offline with no server or a server in mode none, and not when a server does not answer", async () => {
		const offline = async () => ({ kind: "ok" as const, keyId: "offline1" });
		expect(
			(
				await runRotateKey({
					server: fakeLiveServer({ running: false }),
					lock: freeLock(),
					offline,
				})
			).stdout[0],
		).toContain("offline1");
		const none = fakeLiveServer({
			remote: { serverInfo: async () => ({ kind: "ok", value: { ...info, auth: "none" } }) },
		});
		expect((await runRotateKey({ server: none, lock: freeLock(), offline })).stdout[0]).toContain(
			"offline1",
		);
		const silent = fakeLiveServer();
		expect((await runRotateKey({ server: silent, lock: freeLock(), offline })).exitCode).toBe(1);
	});
});
