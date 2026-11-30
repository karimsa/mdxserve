import { describe, expect, it } from "vitest";
import { offerServer } from "../../src/cli/setup-server.js";
import type { OxmgrStatus } from "../../src/setup/service.js";
import { fakeLiveServer } from "../helpers/remote.js";
import { scriptedPrompter } from "../helpers/prompter.js";

const START = 'oxmgr start --name mdxserve "mdxserve serve"';

/** A server that is not running until `start` is called, then answers after `pollsUntilUp` checks. */
function startableServer(pollsUntilUp: number) {
	let started = false;
	let polls = 0;
	const server = fakeLiveServer({
		remote: { listRoots: async () => ({ kind: "ok", value: { roots: [] } }) },
	});
	server.serverRunning = () => started && polls++ >= pollsUntilUp;
	return { server, start: () => (started = true) };
}

function fakeService(status: OxmgrStatus, options: { onStart?: () => void; fail?: string } = {}) {
	const starts: boolean[] = [];
	return {
		starts,
		service: {
			detectOxmgr: async () => status,
			startUnderOxmgr: async (hasEntry: boolean) => {
				starts.push(hasEntry);
				options.onStart?.();
				return options.fail
					? { kind: "error" as const, message: options.fail }
					: { kind: "ok" as const };
			},
		},
	};
}

async function run(options: {
	status: OxmgrStatus;
	server?: ReturnType<typeof fakeLiveServer>;
	interactive?: boolean;
	confirms?: boolean[];
	onStart?: () => void;
	fail?: string;
}) {
	const out: string[] = [];
	const err: string[] = [];
	const slept: number[] = [];
	const prompter = scriptedPrompter({ confirms: options.confirms });
	const { service, starts } = fakeService(options.status, options);
	await offerServer({
		service,
		server: options.server ?? fakeLiveServer({ running: false }),
		interactive: options.interactive ?? true,
		prompter,
		sleep: async (ms) => {
			slept.push(ms);
		},
		print: (line) => out.push(line),
		printError: (line) => err.push(line),
	});
	return { out, err, slept, starts, asked: prompter.asked };
}

const available: OxmgrStatus = { kind: "available", hasEntry: false, command: START };

describe("offerServer", () => {
	it("asks to start mdxserve under oxmgr, starts it, and waits until it answers", async () => {
		const { server, start } = startableServer(2);
		const result = await run({ status: available, server, onStart: start });
		expect(result.asked).toEqual([`No server is running. Start mdxserve under oxmgr (${START})?`]);
		expect(result.starts).toEqual([false]);
		expect(result.slept).toEqual([250, 250]);
		expect(result.out.at(-1)).toBe(
			"mdxserve is running under oxmgr (`oxmgr logs mdxserve` shows its URL)",
		);
	});

	it("restarts the existing oxmgr entry", async () => {
		const { server, start } = startableServer(0);
		const result = await run({
			status: { kind: "available", hasEntry: true, command: "oxmgr restart mdxserve" },
			server,
			onStart: start,
		});
		expect(result.asked[0]).toContain("(oxmgr restart mdxserve)");
		expect(result.starts).toEqual([true]);
	});

	it("says so when the server does not come up in time", async () => {
		const result = await run({ status: available });
		expect(result.starts).toEqual([false]);
		expect(result.slept).toHaveLength(40);
		expect(result.out.at(-1)).toBe(
			"mdxserve did not answer within 10 seconds; check `oxmgr logs mdxserve`",
		);
	});

	it("starts nothing when the user says no", async () => {
		const result = await run({ status: available, confirms: [false] });
		expect(result.starts).toEqual([]);
		expect(result.slept).toEqual([]);
	});

	it("reports a failed start and does not wait", async () => {
		const result = await run({ status: available, fail: "oxmgr start exited 1" });
		expect(result.err).toEqual(["mdxserve: oxmgr start exited 1"]);
		expect(result.slept).toEqual([]);
	});

	it("without a terminal, starts nothing and prints the command", async () => {
		const result = await run({ status: available, interactive: false });
		expect(result.asked).toEqual([]);
		expect(result.starts).toEqual([]);
		expect(result.out).toEqual([
			"==> Starting the server",
			`No server is running; start one under oxmgr with: ${START}`,
		]);
	});

	it("says nothing without oxmgr, or with a server already running", async () => {
		for (const result of [
			await run({ status: { kind: "absent" } }),
			await run({ status: available, server: fakeLiveServer() }),
		]) {
			expect(result.out).toEqual([]);
			expect(result.asked).toEqual([]);
			expect(result.starts).toEqual([]);
		}
	});

	it("does not start anything when the oxmgr list cannot be read", async () => {
		const result = await run({ status: { kind: "unknown", message: "could not read it" } });
		expect(result.starts).toEqual([]);
		expect(result.out.at(-1)).toBe("could not read it; not starting mdxserve under oxmgr");
	});
});
