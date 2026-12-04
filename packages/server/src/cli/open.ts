import fsp from "node:fs/promises";
import path from "node:path";
import { expandHome } from "../roots/paths.js";
import type { LiveServer } from "../servers/mounted-roots.js";
import type { ListSessionsOutput, OpenDocumentOutput } from "../servers/remote.js";
import { FZF_MISSING_MESSAGE, pickDevice, type Picker } from "./devices.js";
import { NO_SERVER_MESSAGE } from "./format.js";
import { BROWSER_APPS, type DocumentOpener } from "./open-browser.js";
import { fail, ok, type CommandOutcome } from "./outcome.js";

const DEVICE_ID = /^[A-Za-z0-9_-]{16}$/;

function refuse(json: boolean | undefined, outcome: object, message: string): CommandOutcome {
	if (!json) return fail(message);
	return { exitCode: 1, stdout: [JSON.stringify(outcome)], stderr: [] };
}

function done(json: boolean | undefined, outcome: object, message: string): CommandOutcome {
	return ok([json ? JSON.stringify(outcome) : message]);
}

/** The refusal for an `open` without `--device-id` that could not ask the operator. */
function deviceIdRequired(
	json: boolean | undefined,
	sessions: ListSessionsOutput["sessions"],
	fzfMissing: boolean,
): CommandOutcome {
	const devices = sessions
		.filter((session) => session.state === "active")
		.map((session) => ({
			id: session.id,
			label: session.label,
			connected: session.connected,
			thisComputer: session.thisComputer,
		}));
	if (json) {
		return {
			exitCode: 1,
			stdout: [JSON.stringify({ kind: "device-id-required", devices })],
			stderr: [],
		};
	}
	const fzfLine = fzfMissing ? [`mdxserve: ${FZF_MISSING_MESSAGE}`] : [];
	if (devices.length === 0) {
		return {
			exitCode: 1,
			stdout: [],
			stderr: ["mdxserve: no paired devices; pair one with: mdxserve devices pair", ...fzfLine],
		};
	}
	const labelWidth = Math.max(...devices.map((device) => device.label.length));
	return {
		exitCode: 1,
		stdout: [],
		stderr: [
			"mdxserve: pass --device-id; paired devices:",
			...devices.map((device) =>
				[
					device.id,
					device.label.padEnd(labelWidth),
					device.connected ? "connected" : "-",
					device.thisComputer ? "this computer" : "",
				]
					.join("  ")
					.trimEnd(),
			),
			...fzfLine,
		],
	};
}

/**
 * `mdxserve open <path> [--device-id <id>]`: ask one paired device to show a document. The
 * path is resolved against the working directory and its links followed (S1); the server checks
 * the rest. Without `--device-id`, at a terminal the operator chooses among the connected paired
 * devices with the picker; anywhere else the verb refuses and lists the paired devices. A browser
 * on this computer that is not connected is opened at the document with `open -a` (S17).
 */
export async function runOpen(
	target: string,
	options: { deviceId?: string; json?: boolean },
	deps: {
		server: LiveServer;
		cwd: string;
		home: string;
		open: DocumentOpener;
		terminal: boolean;
		picker: Picker;
	},
): Promise<CommandOutcome> {
	const { json } = options;
	if (options.deviceId !== undefined && !DEVICE_ID.test(options.deviceId))
		return fail(`not a device id: ${options.deviceId} (see mdxserve devices list)`);
	const resolved = path.resolve(deps.cwd, expandHome(target, deps.home));
	// A path that does not exist is sent as resolved: the server says what is wrong with it.
	const absPath = await fsp.realpath(resolved).catch(() => resolved);
	if (!deps.server.serverRunning()) return fail(NO_SERVER_MESSAGE);
	let { deviceId } = options;
	if (deviceId === undefined) {
		const listed = await deps.server.remote.listSessions();
		if (listed.kind === "unavailable")
			return fail("the running server could not be asked; see the line above");
		if (listed.kind === "error") return fail(listed.message);
		const { sessions } = listed.value;
		const anyConnected = sessions.some(
			(session) => session.state === "active" && session.connected,
		);
		if (!deps.terminal || json || !anyConnected) return deviceIdRequired(json, sessions, false);
		const picked = await pickDevice(sessions, { connected: true }, deps.picker);
		if (picked.kind === "fzf-missing") return deviceIdRequired(json, sessions, true);
		if (picked.kind === "cancelled") return { exitCode: 130, stdout: [], stderr: [] };
		deviceId = picked.id;
	}
	const asked = await deps.server.remote.openDocument({ path: absPath, deviceId });
	if (asked.kind === "unavailable")
		return fail("the running server could not be asked; see the line above");
	if (asked.kind === "error") return fail(asked.message);
	const outcome: OpenDocumentOutput = asked.value;
	const name = path.basename(absPath);
	switch (outcome.kind) {
		case "delivered":
			return done(
				json,
				outcome,
				outcome.result === "opened"
					? `Opened ${name} on ${outcome.label}`
					: `Asked ${outcome.label} to open ${name} (it has unsaved edits)`,
			);
		case "not-in-root":
			return refuse(
				json,
				outcome,
				`${outcome.path} is in no root; add its folder with: mdxserve roots add <dir>`,
			);
		case "not-a-document":
			return refuse(json, outcome, `${outcome.path} is not a document (.md or .mdx)`);
		case "hidden":
			return refuse(json, outcome, `the server does not show ${outcome.path} to devices`);
		case "unknown-device":
			return refuse(
				json,
				outcome,
				`no paired device ${outcome.deviceId} (see mdxserve devices list)`,
			);
		case "too-old":
			return refuse(
				json,
				outcome,
				`${outcome.label} is connected but too old to open documents; update it`,
			);
		case "no-answer":
			return refuse(json, outcome, `${outcome.label} did not answer`);
		case "not-connected": {
			const { thisComputer } = outcome;
			if (thisComputer === undefined)
				return refuse(json, outcome, `${outcome.label} is not connected`);
			const app = thisComputer.browser ? BROWSER_APPS[thisComputer.browser] : undefined;
			const opened = await deps.open(thisComputer.url, app);
			if (opened.kind === "error") return refuse(json, outcome, opened.message);
			// `--json` adds where it opened: the browser's app, or `default`.
			return done(
				json,
				{ ...outcome, openedIn: opened.openedIn },
				opened.openedIn === "default"
					? `Opened ${name} in your default browser`
					: `Opened ${name} in ${opened.openedIn}`,
			);
		}
		default: {
			const exhaustive: never = outcome;
			return fail(`unexpected answer: ${JSON.stringify(exhaustive)}`);
		}
	}
}
