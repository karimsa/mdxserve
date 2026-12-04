import { describe, expect, it } from "vitest";
import { runDevices, runDevicesPick, runUnpair, type Picker } from "../../src/cli/devices.js";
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
	thisComputer: false,
	connected: false,
};

const HERE = {
	...SESSION,
	id: "CCCCCCCCCCCCCCCC",
	label: "Chrome on Mac",
	redeemedFrom: "127.0.0.1",
	thisComputer: true,
};

describe("mdxserve devices list", () => {
	it("prints a table of paired devices, and JSON with --json", async () => {
		const server = fakeLiveServer({
			remote: { listSessions: async () => ({ kind: "ok", value: { sessions: [SESSION] } }) },
		});
		const table = await runDevices({}, { server });
		expect(table.stdout[0]).toMatch(
			/^ID\s+DEVICE\s+STATE\s+CONNECTED\s+THIS COMPUTER\s+PAIRED\s+LAST REFRESH\s+EXPIRES\s+FROM$/,
		);
		expect(table.stdout[1]).toMatch(/^AAAAAAAAAAAAAAAA {2}Safari on iPhone {2}paired {2}no /);
		expect(table.stdout[1]).toContain("100.101.4.7");
		expect(JSON.parse((await runDevices({ json: true }, { server })).stdout[0])).toEqual({
			sessions: [SESSION],
		});
	});

	it("says which paired devices are on this computer (S7)", async () => {
		const server = fakeLiveServer({
			remote: {
				listSessions: async () => ({ kind: "ok", value: { sessions: [SESSION, HERE] } }),
			},
		});
		const table = await runDevices({}, { server });
		const column = table.stdout[0].indexOf("THIS COMPUTER");
		expect(table.stdout[1].slice(column, column + 3)).toBe("no ");
		expect(table.stdout[2].slice(column, column + 3)).toBe("yes");
		const json = JSON.parse((await runDevices({ json: true }, { server })).stdout[0]);
		expect(json.sessions.map((session: { thisComputer: boolean }) => session.thisComputer)).toEqual(
			[false, true],
		);
	});

	it("shows which devices are connected, and lists only those with --connected", async () => {
		const live = { ...HERE, connected: true };
		const server = fakeLiveServer({
			remote: { listSessions: async () => ({ kind: "ok", value: { sessions: [SESSION, live] } }) },
		});
		const table = await runDevices({}, { server });
		const column = table.stdout[0].indexOf("CONNECTED");
		expect(table.stdout[1].slice(column, column + 3)).toBe("no ");
		expect(table.stdout[2].slice(column, column + 3)).toBe("yes");
		const only = await runDevices({ connected: true }, { server });
		expect(only.stdout).toHaveLength(2);
		expect(only.stdout[1]).toContain(live.id);
		const json = JSON.parse(
			(await runDevices({ json: true, connected: true }, { server })).stdout[0],
		);
		expect(json.sessions.map((session: { id: string }) => session.id)).toEqual([live.id]);
		expect((await runDevices({ connected: true }, { server })).exitCode).toBe(0);
	});

	it("says when nothing is paired, and when none runs", async () => {
		const empty = fakeLiveServer({
			remote: { listSessions: async () => ({ kind: "ok", value: { sessions: [] } }) },
		});
		expect((await runDevices({}, { server: empty })).stdout).toEqual([
			"No paired devices. Pair one with: mdxserve devices pair",
		]);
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

const OFFLINE = { kind: "ok" as const, rotated: [{ mode: "code", keyId: "offline1" }] };

describe("mdxserve devices rotate-key", () => {
	const info = { ...TEST_IDENTITY, treeSchemaVersion: 1, tailnetUrls: [] };

	it("asks a running server, in either mode, to rotate, so it drops every paired device itself", async () => {
		for (const auth of ["code", "open"] as const) {
			let offline = 0;
			const server = fakeLiveServer({
				remote: {
					serverInfo: async () => ({ kind: "ok", value: { ...info, auth } }),
					rotateSigningKey: async () => ({ kind: "ok", value: { keyId: "newkey12" } }),
				},
			});
			const outcome = await runRotateKey({
				server,
				lock: freeLock(),
				offline: async () => ((offline += 1), OFFLINE),
			});
			expect(outcome.stdout).toEqual([
				"New signing key newkey12. Every device and browser must pair again: mdxserve devices pair",
			]);
			expect(offline).toBe(0);
		}
	});

	it("rotates offline only while holding the server lock, so a starting server cannot load the old key", async () => {
		let rotated = 0;
		const offline = async () => ((rotated += 1), OFFLINE);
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
			offline: async () => ((heldDuring = lock.held), OFFLINE),
		});
		expect(heldDuring).toBe(true);
		expect(lock.held).toBe(false);
	});

	it("rotates offline with no server, and not when a server does not answer", async () => {
		const offline = async () => OFFLINE;
		expect(
			(
				await runRotateKey({
					server: fakeLiveServer({ running: false }),
					lock: freeLock(),
					offline,
				})
			).stdout[0],
		).toContain("offline1");
		const none = await runRotateKey({
			server: fakeLiveServer({ running: false }),
			lock: freeLock(),
			offline: async () => ({ kind: "ok" as const, rotated: [] }),
		});
		expect(none.exitCode).toBe(0);
		expect(none.stdout).toEqual(["There is no signing key to rotate"]);
		const silent = fakeLiveServer();
		expect((await runRotateKey({ server: silent, lock: freeLock(), offline })).exitCode).toBe(1);
	});
});

describe("mdxserve devices pick", () => {
	const LIVE = { ...HERE, connected: true, lastRefreshAt: "2026-11-28T10:05:00.000Z" };
	const OLDER = { ...SESSION, id: "DDDDDDDDDDDDDDDD", lastRefreshAt: "2026-11-28T10:02:00.000Z" };
	const NEWER = { ...SESSION, id: "EEEEEEEEEEEEEEEE", lastRefreshAt: "2026-11-28T10:09:00.000Z" };
	const WAITING = { ...SESSION, id: "FFFFFFFFFFFFFFFF", state: "pending" as const };

	function serverOf(
		sessions: Array<Omit<typeof SESSION, "state"> & { state: "active" | "pending" }>,
	) {
		return fakeLiveServer({
			remote: { listSessions: async () => ({ kind: "ok", value: { sessions } }) },
		});
	}

	/** A scripted fzf: records its call and answers with `line` chosen from its input, or `code`. */
	function scripted(answer: (input: string) => { code: number; stdout: string }) {
		const calls: Array<{ command: string; args: string[]; input: string }> = [];
		const picker: Picker = async (command, args, input) => {
			calls.push({ command, args, input });
			return answer(input);
		};
		return { picker, calls };
	}

	it("prints only the id of the chosen line", async () => {
		const fzf = scripted((input) => ({ code: 0, stdout: `${input.split("\n")[0]}\n` }));
		const outcome = await runDevicesPick({}, { server: serverOf([OLDER]), picker: fzf.picker });
		expect(outcome).toEqual({ exitCode: 0, stdout: [OLDER.id], stderr: [] });
		expect(fzf.calls[0].command).toBe("fzf");
		expect(fzf.calls[0].args).toEqual(
			expect.arrayContaining(["--with-nth", "2..", "--select-1", "--exit-0", "--delimiter", "\\t"]),
		);
	});

	it("lists redeemed pairings only, connected first, then this computer, then the latest refresh", async () => {
		const here = { ...HERE, lastRefreshAt: "2026-11-28T10:01:00.000Z" };
		const fzf = scripted(() => ({ code: 1, stdout: "" }));
		await runDevicesPick(
			{},
			{ server: serverOf([OLDER, WAITING, NEWER, here, LIVE]), picker: fzf.picker },
		);
		const rows = fzf.calls[0].input.trimEnd().split("\n");
		expect(rows.map((row) => row.split("\t")[0])).toEqual([LIVE.id, here.id, NEWER.id, OLDER.id]);
		const [id, label, from, connected, thisComputer] = rows[0].split("\t");
		expect([id, label, from, connected, thisComputer]).toEqual([
			LIVE.id,
			"Chrome on Mac",
			"127.0.0.1",
			"connected",
			"this computer",
		]);
	});

	it("shows only connected devices with --connected", async () => {
		const fzf = scripted((input) => ({ code: 0, stdout: input }));
		const outcome = await runDevicesPick(
			{ connected: true },
			{ server: serverOf([OLDER, LIVE]), picker: fzf.picker },
		);
		expect(fzf.calls[0].input.trimEnd().split("\n")).toHaveLength(1);
		expect(outcome.stdout).toEqual([LIVE.id]);
	});

	it("exits non-zero with nothing on stdout when cancelled, nothing matches or nothing is listed", async () => {
		for (const code of [1, 130]) {
			const fzf = scripted(() => ({ code, stdout: "" }));
			const outcome = await runDevicesPick({}, { server: serverOf([OLDER]), picker: fzf.picker });
			expect(outcome.exitCode).toBe(1);
			expect(outcome.stdout).toEqual([]);
		}
		const fzf = scripted(() => ({ code: 0, stdout: "" }));
		const empty = await runDevicesPick({}, { server: serverOf([WAITING]), picker: fzf.picker });
		expect(empty.exitCode).toBe(1);
		expect(empty.stdout).toEqual([]);
		expect(fzf.calls).toEqual([]);
	});

	it("says how to install fzf when it is missing", async () => {
		const fzf = scripted(() => ({ code: 127, stdout: "" }));
		expect(await runDevicesPick({}, { server: serverOf([OLDER]), picker: fzf.picker })).toEqual({
			exitCode: 1,
			stdout: [],
			stderr: ["mdxserve: fzf not found (brew install fzf)"],
		});
	});

	it("says when no server runs", async () => {
		const fzf = scripted(() => ({ code: 0, stdout: "" }));
		const outcome = await runDevicesPick(
			{},
			{ server: fakeLiveServer({ running: false }), picker: fzf.picker },
		);
		expect(outcome.exitCode).toBe(1);
	});
});
