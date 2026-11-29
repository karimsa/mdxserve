import { describe, expect, it } from "vitest";
import { readPairQuery } from "@mdxserve/shared/pairing";
import { runPair, type PairDeps, type PairOptions } from "../../src/cli/pair.js";
import { fakeLiveServer } from "../helpers/remote.js";
import type { Remote } from "../../src/servers/remote.js";
import { TEST_IDENTITY } from "../helpers/server-info.js";

const CODE = "Abcdefghijklmnopqrstuv";
const INFO = {
	...TEST_IDENTITY,
	auth: "jwt",
	treeSchemaVersion: 1,
	tailnetUrls: [] as string[],
};

function setup(
	remote: Partial<Remote> = {},
	statuses: Array<"pending" | "paired" | "expired" | "ended"> = ["paired"],
) {
	const written: string[] = [];
	const opened: string[] = [];
	let clock = 0;
	let polls = 0;
	const deps: PairDeps = {
		server: fakeLiveServer({
			remote: {
				serverInfo: async () => ({ kind: "ok", value: INFO }),
				createPairing: async () => ({
					kind: "ok",
					value: { sessionId: "SSSSSSSSSSSSSSSS", code: CODE, expiresInSeconds: 600 },
				}),
				pairingStatus: async () => {
					const state = statuses[Math.min(polls, statuses.length - 1)];
					polls += 1;
					return {
						kind: "ok",
						value:
							state === "paired"
								? { state, label: "Safari on iPhone", redeemedFrom: "100.101.4.7" }
								: { state },
					};
				},
				...remote,
			},
		}),
		localUrl: () => "http://127.0.0.1:4040",
		open: async (url) => {
			opened.push(url);
			return { kind: "ok" };
		},
		write: (line) => written.push(line),
		sleep: async (ms) => {
			clock += ms;
		},
		now: () => clock,
	};
	return { deps, written, opened, polls: () => polls };
}

const run = (options: PairOptions, deps: PairDeps) => runPair(options, deps);

describe("mdxserve pair", () => {
	it("prints the pair URL with both tokens, waits, and names the device that paired (P12)", async () => {
		const { deps, written } = setup({}, ["pending", "pending", "paired"]);
		const outcome = await run({}, deps);
		expect(outcome).toEqual({
			exitCode: 0,
			stdout: ["Paired: Safari on iPhone (100.101.4.7)"],
			stderr: [],
		});
		const url = written.find((line) => line.startsWith("http"));
		expect(url).toBeDefined();
		const parsed = new URL(url ?? "");
		expect(parsed.origin).toBe("http://127.0.0.1:4040");
		expect(parsed.pathname).toBe("/pair");
		expect(readPairQuery(parsed.search)).toBe(CODE);
		expect([...parsed.searchParams.keys()]).toEqual(["code"]);
	});

	it("prefers the tailnet https address, and --origin over everything", async () => {
		const tailnet = setup({
			serverInfo: async () => ({
				kind: "ok",
				value: { ...INFO, tailnetUrls: ["https://box.tail1.ts.net"] },
			}),
		});
		await run({ wait: false }, tailnet.deps);
		expect(tailnet.written.some((line) => line.startsWith("https://box.tail1.ts.net/pair?"))).toBe(
			true,
		);
		const given = setup();
		await run({ wait: false, origin: "http://localhost:5173" }, given.deps);
		expect(given.written.some((line) => line.startsWith("http://localhost:5173/pair?"))).toBe(true);
		for (const bad of ["ftp://x", "https://user:pw@x", "https://x/path", "not a url"]) {
			expect((await run({ origin: bad }, setup().deps)).exitCode).toBe(1);
		}
	});

	it("--open opens the loopback URL in the browser and prints no link (P7)", async () => {
		const { deps, written, opened } = setup({
			serverInfo: async () => ({
				kind: "ok",
				value: { ...INFO, tailnetUrls: ["https://box.tail1.ts.net"] },
			}),
		});
		const outcome = await run({ open: true }, deps);
		expect(outcome.exitCode).toBe(0);
		expect(opened).toHaveLength(1);
		expect(opened[0].startsWith("http://127.0.0.1:4040/pair?")).toBe(true);
		expect(written.join("\n")).not.toContain(CODE);
	});

	it("prints the link when the browser cannot be opened", async () => {
		const { deps, written } = setup();
		deps.open = async () => ({
			kind: "error",
			message: "--open works on macOS only; open the URL above in a browser",
		});
		const outcome = await run({ open: true }, deps);
		expect(outcome.exitCode).toBe(1);
		expect(written.some((line) => line.includes("/pair?"))).toBe(true);
	});

	it("gives up after 10 minutes with the message to run it again", async () => {
		const { deps, polls } = setup({}, ["pending"]);
		const outcome = await run({}, deps);
		expect(outcome).toEqual({
			exitCode: 1,
			stdout: [],
			stderr: ["mdxserve: Nobody used the code. Run `mdxserve pair` again."],
		});
		expect(polls()).toBeGreaterThanOrEqual(590);
	});

	it("stops at expired and ended", async () => {
		expect((await run({}, setup({}, ["expired"]).deps)).stderr[0]).toContain(
			"Nobody used the code",
		);
		expect((await run({}, setup({}, ["ended"]).deps)).stderr[0]).toContain("ended");
	});

	it("--json prints the URL, the session and the window, and does not wait", async () => {
		const { deps, polls } = setup();
		const outcome = await run({ json: true }, deps);
		const printed = JSON.parse(outcome.stdout[0]);
		expect(printed).toMatchObject({ sessionId: "SSSSSSSSSSSSSSSS", expiresInSeconds: 600 });
		expect(printed.url).toContain(`/pair?code=${CODE}`);
		expect(polls()).toBe(0);
	});

	it("says there is nothing to pair in mode none, and that no server runs", async () => {
		const none = setup({
			serverInfo: async () => ({ kind: "ok", value: { ...INFO, auth: "none" } }),
		});
		expect(await run({}, none.deps)).toEqual({
			exitCode: 0,
			stdout: ["This server needs no pairing.", "Open http://127.0.0.1:4040"],
			stderr: [],
		});
		const stopped = setup();
		stopped.deps.server = fakeLiveServer({ running: false });
		expect((await run({}, stopped.deps)).stderr[0]).toContain("No mdxserve server is running");
	});

	it("reports the server's refusal to start a pairing", async () => {
		const { deps } = setup({
			createPairing: async () => ({
				kind: "error",
				message: "Too many pairings are waiting or active",
			}),
		});
		expect((await run({}, deps)).stderr).toEqual([
			"mdxserve: Too many pairings are waiting or active",
		]);
	});
});

it("never prints a token: the link and the JSON carry only the one-time code", async () => {
	const { assert, asyncProperty, stringMatching, boolean } = await import("fast-check");
	await assert(
		asyncProperty(stringMatching(/^[A-Za-z0-9_-]{22}$/), boolean(), async (code, json) => {
			const { deps, written } = setup({
				createPairing: async () => ({
					kind: "ok",
					value: { sessionId: "SSSSSSSSSSSSSSSS", code, expiresInSeconds: 600 },
				}),
			});
			const outcome = await runPair({ json, wait: false }, deps);
			const printed = [...written, ...outcome.stdout, ...outcome.stderr].join("\n");
			expect(printed).not.toMatch(/eyJ|auth_token|refresh_token/);
			for (const url of printed.match(/https?:\/\/\S+/g) ?? []) {
				expect([...new URL(url.replace(/[",}]+$/, "")).searchParams.keys()]).toEqual(["code"]);
			}
		}),
		{ numRuns: 50 },
	);
});
