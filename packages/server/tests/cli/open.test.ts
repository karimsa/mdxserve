import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runOpen } from "../../src/cli/open.js";
import type { Picker } from "../../src/cli/devices.js";
import { defaultDocumentOpener, type DocumentOpener } from "../../src/cli/open-browser.js";

type BrowserApp = Parameters<DocumentOpener>[1];
import type { OpenDocumentInput, OpenDocumentOutput } from "../../src/servers/remote.js";
import { fakeLiveServer } from "../helpers/remote.js";

let dir: string;
beforeAll(async () => {
	dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "mdxserve-cli-open-")));
	await fs.writeFile(path.join(dir, "plan.md"), "# Plan\n");
	await fs.symlink(path.join(dir, "plan.md"), path.join(dir, "link.md"));
});
afterAll(() => fs.rm(dir, { recursive: true, force: true }));

const DEVICE = "AAAAAAAAAAAAAAAA";

/** Runs `mdxserve open` against a server that answers `answer`, recording what it was asked and opened. */
async function run(
	answer: OpenDocumentOutput,
	options: {
		deviceId?: string;
		json?: boolean;
		target?: string;
		opener?: DocumentOpener;
	} = {},
) {
	const asked: OpenDocumentInput[] = [];
	const opened: Array<{ url: string; app: BrowserApp | undefined }> = [];
	const server = fakeLiveServer({
		remote: {
			openDocument: async (input) => {
				asked.push(input);
				return { kind: "ok", value: answer };
			},
		},
	});
	const outcome = await runOpen(
		options.target ?? "plan.md",
		{ deviceId: options.deviceId ?? DEVICE, json: options.json },
		{
			terminal: false,
			picker: async () => ({ code: 127, stdout: "" }),
			server,
			cwd: dir,
			home: os.homedir(),
			open:
				options.opener ??
				(async (url, app) => {
					opened.push({ url, app });
					return { kind: "ok", openedIn: app ?? "default" };
				}),
		},
	);
	return { outcome, asked, opened };
}

describe("mdxserve open", () => {
	it("sends the path resolved against the working directory, links followed (S1)", async () => {
		const { asked } = await run(
			{ kind: "delivered", result: "opened", label: "Chrome on Mac" },
			{ target: "link.md", deviceId: "AAAAAAAAAAAAAAAA" },
		);
		expect(asked).toEqual([{ path: path.join(dir, "plan.md"), deviceId: "AAAAAAAAAAAAAAAA" }]);
	});

	it("says what happened, exit 0 when delivered", async () => {
		expect(
			(await run({ kind: "delivered", result: "opened", label: "Chrome on Mac" })).outcome,
		).toEqual({ exitCode: 0, stdout: ["Opened plan.md on Chrome on Mac"], stderr: [] });
		expect(
			(await run({ kind: "delivered", result: "asked", label: "Chrome on Mac" })).outcome.stdout,
		).toEqual(["Asked Chrome on Mac to open plan.md (it has unsaved edits)"]);
	});

	it("words every refusal and exits 1 (S19)", async () => {
		const cases: Array<[OpenDocumentOutput, string]> = [
			[
				{ kind: "not-in-root", path: "/x/plan.md" },
				"/x/plan.md is in no root; add its folder with: mdxserve roots add <dir>",
			],
			[
				{ kind: "not-a-document", path: "/x/plan.png" },
				"/x/plan.png is not a document (.md or .mdx)",
			],
			[
				{ kind: "hidden", path: "/x/.notes/plan.md" },
				"the server does not show /x/.notes/plan.md to devices",
			],
			[
				{ kind: "unknown-device", deviceId: "AAAAAAAAAAAAAAAA" },
				"no paired device AAAAAAAAAAAAAAAA (see mdxserve devices list)",
			],
			[
				{ kind: "too-old", label: "Chrome on Mac" },
				"Chrome on Mac is connected but too old to open documents; update it",
			],
			[{ kind: "no-answer", label: "Chrome on Mac" }, "Chrome on Mac did not answer"],
			[{ kind: "not-connected", label: "iPhone" }, "iPhone is not connected"],
		];
		for (const [answer, message] of cases) {
			const { outcome } = await run(answer);
			expect(outcome).toEqual({ exitCode: 1, stdout: [], stderr: [`mdxserve: ${message}`] });
		}
	});

	it("opens a browser on this computer that is not connected in its own app, else the default (S17)", async () => {
		const url = "http://localhost:4040/x/plan.md";
		const chrome = await run({
			kind: "not-connected",
			label: "Chrome on Mac",
			thisComputer: { url, browser: "chrome" },
		});
		expect(chrome.opened).toEqual([{ url, app: "Google Chrome" }]);
		expect(chrome.outcome).toEqual({
			exitCode: 0,
			stdout: ["Opened plan.md in Google Chrome"],
			stderr: [],
		});
		const unknown = await run({ kind: "not-connected", label: "Browser", thisComputer: { url } });
		expect(unknown.opened).toEqual([{ url, app: undefined }]);
		expect(unknown.outcome.stdout).toEqual(["Opened plan.md in your default browser"]);
		// Chrome not installed: the opener fell back to the default browser.
		const fellBack = await run(
			{ kind: "not-connected", label: "Edge on Mac", thisComputer: { url, browser: "edge" } },
			{ opener: async () => ({ kind: "ok", openedIn: "default" }) },
		);
		expect(fellBack.outcome.stdout).toEqual(["Opened plan.md in your default browser"]);
		const failed = await run(
			{ kind: "not-connected", label: "Edge on Mac", thisComputer: { url, browser: "edge" } },
			{
				opener: async () => ({
					kind: "error",
					message: `the browser could not be opened; open ${url}`,
				}),
			},
		);
		expect(failed.outcome.exitCode).toBe(1);
	});

	it("prints one JSON object with --json, exit 1 for a refusal", async () => {
		const delivered = await run(
			{ kind: "delivered", result: "opened", label: "Chrome on Mac" },
			{ json: true },
		);
		expect(JSON.parse(delivered.outcome.stdout.join("\n"))).toEqual({
			kind: "delivered",
			result: "opened",
			label: "Chrome on Mac",
		});
		const refused = await run({ kind: "no-answer", label: "iPhone" }, { json: true });
		expect(refused.outcome.exitCode).toBe(1);
		expect(JSON.parse(refused.outcome.stdout.join("\n"))).toEqual({
			kind: "no-answer",
			label: "iPhone",
		});
		const here = await run(
			{
				kind: "not-connected",
				label: "Safari on Mac",
				thisComputer: { url: "http://localhost:4040/x/plan.md", browser: "safari" },
			},
			{ json: true },
		);
		expect(JSON.parse(here.outcome.stdout.join("\n"))).toMatchObject({ openedIn: "Safari" });
	});

	it("refuses a malformed device id before asking, and says when no server runs", async () => {
		const { outcome, asked } = await run(
			{ kind: "no-answer", label: "iPhone" },
			{ deviceId: "abc" },
		);
		expect(outcome.exitCode).toBe(1);
		expect(outcome.stderr[0]).toContain("not a device id: abc");
		expect(asked).toEqual([]);
		const stopped = await runOpen(
			"plan.md",
			{},
			{
				server: fakeLiveServer({ running: false }),
				cwd: dir,
				home: os.homedir(),
				open: async () => ({ kind: "ok", openedIn: "default" }),
				terminal: true,
				picker: async () => ({ code: 0, stdout: "" }),
			},
		);
		expect(stopped.exitCode).toBe(1);
	});
});

const LIVE = {
	id: "AAAAAAAAAAAAAAAA",
	label: "Chrome on Mac",
	state: "active" as const,
	createdAt: "2026-11-28T10:00:00.000Z",
	refreshExpiresAt: "2026-11-29T10:00:00.000Z",
	redeemedFrom: "127.0.0.1",
	thisComputer: true,
	connected: true,
};
const PHONE = {
	...LIVE,
	id: "BBBBBBBBBBBBBBBB",
	label: "iPhone",
	thisComputer: false,
	connected: false,
};

/** `mdxserve open` with no --device-id, against paired devices `sessions` and a scripted fzf. */
async function runWithoutId(
	sessions: Array<typeof LIVE>,
	options: { terminal: boolean; json?: boolean; picked?: { code: number; stdout: string } },
) {
	const asked: OpenDocumentInput[] = [];
	const picks: string[] = [];
	const picker: Picker = async (_command, _args, input) => {
		picks.push(input);
		return options.picked ?? { code: 0, stdout: `${LIVE.id}\tChrome on Mac\n` };
	};
	const outcome = await runOpen(
		"plan.md",
		{ json: options.json },
		{
			server: fakeLiveServer({
				remote: {
					listSessions: async () => ({ kind: "ok", value: { sessions } }),
					openDocument: async (input) => {
						asked.push(input);
						return {
							kind: "ok",
							value: { kind: "delivered", result: "opened", label: LIVE.label },
						};
					},
				},
			}),
			cwd: dir,
			home: os.homedir(),
			open: async () => ({ kind: "ok", openedIn: "default" }),
			terminal: options.terminal,
			picker,
		},
	);
	return { outcome, asked, picks };
}

describe("mdxserve open without --device-id", () => {
	it("at a terminal, sends to the connected paired device the operator picks", async () => {
		const { outcome, asked, picks } = await runWithoutId([PHONE, LIVE], { terminal: true });
		expect(asked).toEqual([{ path: path.join(dir, "plan.md"), deviceId: LIVE.id }]);
		expect(outcome.stdout).toEqual(["Opened plan.md on Chrome on Mac"]);
		// Only the connected device is offered.
		expect(picks[0].trimEnd().split("\n")).toHaveLength(1);
		expect(picks[0]).toContain(LIVE.id);
	});

	it("sends nothing and exits 130 when the operator cancels", async () => {
		for (const code of [1, 130]) {
			const { outcome, asked } = await runWithoutId([LIVE], {
				terminal: true,
				picked: { code, stdout: "" },
			});
			expect(outcome).toEqual({ exitCode: 130, stdout: [], stderr: [] });
			expect(asked).toEqual([]);
		}
	});

	it("without a terminal, refuses and lists every paired device", async () => {
		const { outcome, asked, picks } = await runWithoutId([PHONE, LIVE], { terminal: false });
		expect(outcome).toEqual({
			exitCode: 1,
			stdout: [],
			stderr: [
				"mdxserve: pass --device-id; paired devices:",
				"BBBBBBBBBBBBBBBB  iPhone         -",
				"AAAAAAAAAAAAAAAA  Chrome on Mac  connected  this computer",
			],
		});
		expect(asked).toEqual([]);
		expect(picks).toEqual([]);
	});

	it("with --json, refuses with device-id-required even at a terminal", async () => {
		const { outcome, picks } = await runWithoutId([PHONE, LIVE], { terminal: true, json: true });
		expect(outcome.exitCode).toBe(1);
		expect(JSON.parse(outcome.stdout[0])).toEqual({
			kind: "device-id-required",
			devices: [
				{ id: PHONE.id, label: "iPhone", connected: false, thisComputer: false },
				{ id: LIVE.id, label: "Chrome on Mac", connected: true, thisComputer: true },
			],
		});
		expect(picks).toEqual([]);
	});

	it("with no connected device, refuses without running the picker", async () => {
		const { outcome, picks } = await runWithoutId([PHONE], { terminal: true });
		expect(outcome.stderr[0]).toBe("mdxserve: pass --device-id; paired devices:");
		expect(picks).toEqual([]);
	});

	it("adds the fzf line to the refusal when fzf is missing", async () => {
		const { outcome } = await runWithoutId([LIVE], {
			terminal: true,
			picked: { code: 127, stdout: "" },
		});
		expect(outcome.exitCode).toBe(1);
		expect(outcome.stderr[0]).toBe("mdxserve: pass --device-id; paired devices:");
		expect(outcome.stderr.at(-1)).toBe("mdxserve: fzf not found (brew install fzf)");
	});

	it("names `mdxserve devices pair` when nothing is paired", async () => {
		const text = await runWithoutId([], { terminal: true });
		expect(text.outcome.stderr).toEqual([
			"mdxserve: no paired devices; pair one with: mdxserve devices pair",
		]);
		const json = await runWithoutId([], { terminal: false, json: true });
		expect(JSON.parse(json.outcome.stdout[0])).toEqual({ kind: "device-id-required", devices: [] });
	});

	it("leaves out a pairing still waiting", async () => {
		const waiting = { ...PHONE, id: "WWWWWWWWWWWWWWWW", state: "pending" as never };
		const { outcome } = await runWithoutId([waiting], { terminal: false });
		expect(outcome.stderr[0]).toContain("pair one with");
	});
});

describe("defaultDocumentOpener", () => {
	const url = "http://localhost:4040/x/plan.md";

	it("opens the browser's app, and the default browser when the app is not installed", async () => {
		const runs: string[][] = [];
		const installed = new Set(["Safari"]);
		const opener = defaultDocumentOpener("darwin", async (args) => {
			runs.push(args);
			return args[0] !== "-a" || installed.has(args[1]);
		});
		expect(await opener(url, "Safari")).toEqual({ kind: "ok", openedIn: "Safari" });
		expect(await opener(url, "Google Chrome")).toEqual({ kind: "ok", openedIn: "default" });
		expect(await opener(url, undefined)).toEqual({ kind: "ok", openedIn: "default" });
		expect(runs).toEqual([["-a", "Safari", url], ["-a", "Google Chrome", url], [url], [url]]);
	});

	it("fails when nothing opens, and off macOS", async () => {
		expect((await defaultDocumentOpener("darwin", async () => false)(url, "Safari")).kind).toBe(
			"error",
		);
		expect((await defaultDocumentOpener("linux", async () => true)(url, "Safari")).kind).toBe(
			"error",
		);
	});
});
