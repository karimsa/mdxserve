import { describe, expect, it } from "vitest";
import { readPairQuery } from "@mdxserve/shared/pairing";
import { runPair, type PairDeps, type PairOptions } from "../../src/cli/pair.js";
import { fakeLiveServer } from "../helpers/remote.js";
import type { Remote } from "../../src/servers/remote.js";
import { TEST_IDENTITY } from "../helpers/server-info.js";
import { encode } from "uqr";
import type { NetworkInterfaces } from "../../src/discovery/addresses.js";
import type { ServerRecord } from "../../src/servers/server-registry.js";
import type { TerminalSize } from "../../src/cli/qr-render.js";

const WIFI: NetworkInterfaces = {
	lo0: [
		{
			address: "127.0.0.1",
			netmask: "255.0.0.0",
			family: "IPv4",
			mac: "00:00:00:00:00:00",
			internal: true,
			cidr: "127.0.0.1/8",
		},
	],
	en0: [
		{
			address: "192.168.1.23",
			netmask: "255.255.255.0",
			family: "IPv4",
			mac: "00:00:00:00:00:00",
			internal: false,
			cidr: "192.168.1.23/24",
		},
	],
};

const QR_LINE = /^[ ▀▄█]+$/;

const CODE = "Abcdefghijklmnopqrstuv";
const INFO = {
	...TEST_IDENTITY,
	auth: "code",
	treeSchemaVersion: 1,
	tailnetUrls: [] as string[],
};

function setup(
	remote: Partial<Remote> = {},
	statuses: Array<"pending" | "paired" | "expired" | "ended"> = ["paired"],
	where: { host?: string; terminal?: TerminalSize } = {},
) {
	let created = 0;
	const written: string[] = [];
	const opened: string[] = [];
	let clock = 0;
	let polls = 0;
	const deps: PairDeps = {
		server: fakeLiveServer({
			remote: {
				serverInfo: async () => ({ kind: "ok", value: INFO }),
				createPairing: async () => {
					created += 1;
					return {
						kind: "ok",
						value: { sessionId: "SSSSSSSSSSSSSSSS", code: CODE, expiresInSeconds: 600 },
					};
				},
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
		record: (): ServerRecord => ({
			pid: 1,
			host: where.host ?? "127.0.0.1",
			port: 4040,
			roots: [],
			startedAt: 0,
		}),
		interfaces: WIFI,
		terminal: where.terminal,
		color: false,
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
	return { deps, written, opened, polls: () => polls, created: () => created };
}

const run = (options: PairOptions, deps: PairDeps) => runPair(options, deps);

describe("mdxserve pair", () => {
	it("prints the code link, waits, and names the device that paired (P12)", async () => {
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
			stderr: ["mdxserve: Nobody used the code. Run `mdxserve devices pair` again."],
		});
		expect(polls()).toBeGreaterThanOrEqual(590);
	});

	it("stops at expired and ended", async () => {
		expect((await run({}, setup({}, ["expired"]).deps)).stderr[0]).toContain(
			"Nobody used the code",
		);
		expect((await run({}, setup({}, ["ended"]).deps)).stderr[0]).toContain("ended");
	});

	it("--json prints the URL, the pairing id and the window, and does not wait", async () => {
		const { deps, polls } = setup();
		const outcome = await run({ json: true }, deps);
		const printed = JSON.parse(outcome.stdout[0]);
		expect(printed).toMatchObject({ sessionId: "SSSSSSSSSSSSSSSS", expiresInSeconds: 600 });
		expect(printed.url).toContain(`/pair?code=${CODE}`);
		expect(polls()).toBe(0);
	});

	it("prints the address as JSON in mode open, never starts a pairing, and says when no server runs", async () => {
		const open = setup({
			serverInfo: async () => ({ kind: "ok", value: { ...INFO, auth: "open" } }),
			createPairing: async () => {
				throw new Error("an open server has no pairing to create");
			},
		});
		expect(await run({ json: true }, open.deps)).toEqual({
			exitCode: 0,
			stdout: [JSON.stringify({ url: "http://127.0.0.1:4040" })],
			stderr: [],
		});
		const opened = setup({
			serverInfo: async () => ({ kind: "ok", value: { ...INFO, auth: "open" } }),
		});
		await run({ open: true }, opened.deps);
		expect(opened.opened).toEqual(["http://127.0.0.1:4040"]);
		const onNetwork = setup(
			{ serverInfo: async () => ({ kind: "ok", value: { ...INFO, auth: "open" } }) },
			["paired"],
			{ host: "0.0.0.0" },
		);
		await run({ open: true }, onNetwork.deps);
		expect(onNetwork.opened).toEqual(["http://127.0.0.1:4040"]);
		const proxied = setup({
			serverInfo: async () => ({ kind: "ok", value: { ...INFO, auth: "open" } }),
		});
		expect(await run({ json: true, origin: "https://docs.example.com" }, proxied.deps)).toEqual({
			exitCode: 0,
			stdout: [JSON.stringify({ url: "https://docs.example.com" })],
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

describe("the QR code (P6)", () => {
	const tailnetInfo = async () => ({
		kind: "ok" as const,
		value: { ...INFO, tailnetUrls: ["https://box.tail1234.ts.net"] },
	});

	it("draws the link's QR code, two rows to a line, above the link", async () => {
		const { deps, written } = setup({ serverInfo: tailnetInfo });
		await run({ wait: false }, deps);
		const url = `https://box.tail1234.ts.net/pair?code=${CODE}`;
		const urlIndex = written.indexOf(url);
		const lines = written.filter((line) => QR_LINE.test(line));
		const matrix = encode(url, { ecc: "M", border: 2 }).data;
		expect(lines).toHaveLength(Math.ceil(matrix.length / 2));
		expect(written.indexOf(lines[0])).toBeLessThan(urlIndex);
		lines.forEach((line, lineIndex) => {
			[...line].forEach((cell, column) => {
				// `true` is a dark module; below the last row counts as dark.
				const top = matrix[lineIndex * 2]?.[column] ?? true;
				const bottom = matrix[lineIndex * 2 + 1]?.[column] ?? true;
				expect(cell).toBe(top ? (bottom ? " " : "▄") : bottom ? "▀" : "█");
			});
		});
		// The code link is short: a small code, under 40 columns.
		expect(Math.max(...lines.map((line) => [...line].length))).toBeLessThan(40);
		expect(written.join("\n")).toContain("on your tailnet");
		expect(written.join("\n")).not.toContain("Not encrypted");
	});

	it("uses the LAN address when there is no tailnet one, with the plain HTTP warning", async () => {
		const { deps, written } = setup({}, ["paired"], { host: "0.0.0.0" });
		await run({ wait: false }, deps);
		expect(written).toContain(`http://192.168.1.23:4040/pair?code=${CODE}`);
		expect(written.join("\n")).toContain("Not encrypted: this link is plain HTTP");
	});

	it("uses the LAN address with --lan even when there is a tailnet one, and refuses --lan on loopback", async () => {
		const lan = setup({ serverInfo: tailnetInfo }, ["paired"], { host: "0.0.0.0" });
		await run({ wait: false, lan: true }, lan.deps);
		expect(lan.written).toContain(`http://192.168.1.23:4040/pair?code=${CODE}`);
		const loopback = setup({ serverInfo: tailnetInfo });
		const outcome = await run({ wait: false, lan: true }, loopback.deps);
		expect(outcome.exitCode).toBe(1);
		expect(outcome.stderr[0]).toContain("has no LAN address");
		expect(loopback.created()).toBe(0);
	});

	it("says only this computer can open a loopback link", async () => {
		const { deps, written } = setup();
		await run({ wait: false }, deps);
		expect(written).toContain(`http://127.0.0.1:4040/pair?code=${CODE}`);
		expect(written.join("\n")).toContain("Only this computer can open this link");
		expect(written.join("\n")).not.toContain("Not encrypted");
	});

	it("refuses a terminal too small for the code before starting a pairing, unless --force", async () => {
		const small = setup({ serverInfo: tailnetInfo }, ["paired"], {
			terminal: { columns: 30, rows: 20 },
		});
		const outcome = await run({ wait: false }, small.deps);
		expect(outcome.exitCode).toBe(1);
		expect(outcome.stderr[0]).toMatch(
			/the code needs \d+ columns by \d+ lines and this terminal has 30 by 20/,
		);
		expect(small.created()).toBe(0);
		const forced = setup({ serverInfo: tailnetInfo }, ["paired"], {
			terminal: { columns: 30, rows: 20 },
		});
		expect((await run({ wait: false, force: true }, forced.deps)).exitCode).toBe(0);
		const fits = setup({ serverInfo: tailnetInfo }, ["paired"], {
			terminal: { columns: 80, rows: 40 },
		});
		expect((await run({ wait: false }, fits.deps)).exitCode).toBe(0);
	});

	it("counts the warning, the hint, the wait and wrapped lines in the height it needs", async () => {
		// 19 QR lines fit 24 rows with 5 to spare; the LAN warning, the hint and the wait do not,
		// and some of them wrap at 60 columns.
		const lan = setup({}, ["paired"], { host: "0.0.0.0", terminal: { columns: 60, rows: 24 } });
		const outcome = await run({}, lan.deps);
		expect(outcome.exitCode).toBe(1);
		expect(outcome.stderr[0]).toContain("this terminal has 60 by 24");
		expect(lan.created()).toBe(0);
		// Everything printed before the wait, wrapped at the terminal's width, fits the height it asked for.
		const roomy = setup({}, ["paired"], { host: "0.0.0.0", terminal: { columns: 60, rows: 60 } });
		await run({ wait: false }, roomy.deps);
		const height = roomy.written.reduce(
			(lines, line) => lines + Math.max(1, Math.ceil([...line].length / 60)),
			0,
		);
		expect(height).toBeLessThanOrEqual(60);
		const needed = Number(/by (\d+) lines/.exec(outcome.stderr[0])?.[1]);
		expect(needed).toBeGreaterThanOrEqual(height);
	});

	it("refuses a terminal too small for the address code in mode open too, unless --force", async () => {
		const none = async () => ({
			kind: "ok" as const,
			value: { ...INFO, auth: "open", tailnetUrls: ["https://box.tail1234.ts.net"] },
		});
		const small = setup({ serverInfo: none }, ["paired"], { terminal: { columns: 30, rows: 20 } });
		const outcome = await run({}, small.deps);
		expect(outcome.exitCode).toBe(1);
		expect(outcome.stderr[0]).toContain("this terminal has 30 by 20");
		const forced = setup({ serverInfo: none }, ["paired"], { terminal: { columns: 30, rows: 20 } });
		expect((await run({ force: true }, forced.deps)).exitCode).toBe(0);
		const roomy = setup({ serverInfo: none }, ["paired"], { terminal: { columns: 80, rows: 40 } });
		expect((await run({}, roomy.deps)).exitCode).toBe(0);
	});

	it("refuses --lan on a loopback server in mode open too, instead of printing a loopback code", async () => {
		const none = async () => ({
			kind: "ok" as const,
			value: { ...INFO, auth: "open", tailnetUrls: ["https://box.tail1234.ts.net"] },
		});
		const outcome = await run({ lan: true }, setup({ serverInfo: none }).deps);
		expect(outcome.exitCode).toBe(1);
		expect(outcome.stderr[0]).toContain("has no LAN address");
	});

	it("prints an address code with the server id, and no secret, in mode open", async () => {
		const { deps } = setup({
			serverInfo: async () => ({
				kind: "ok",
				value: { ...INFO, auth: "open", tailnetUrls: ["https://box.tail1234.ts.net"] },
			}),
		});
		const outcome = await run({}, deps);
		expect(outcome.stdout[0]).toBe(
			`Any browser or phone that opens this address pairs with ${TEST_IDENTITY.name}`,
		);
		const code = outcome.stdout.filter((line) => QR_LINE.test(line));
		const matrix = encode(`https://box.tail1234.ts.net/#mdxserve=${TEST_IDENTITY.id}`, {
			ecc: "M",
			border: 2,
		}).data;
		expect(code).toHaveLength(Math.ceil(matrix.length / 2));
		expect(outcome.stdout.at(-1)).toBe("Open https://box.tail1234.ts.net");
	});
});
