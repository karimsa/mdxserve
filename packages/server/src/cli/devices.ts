import type { LiveServer } from "../servers/mounted-roots.js";
import type { ListSessionsOutput } from "../servers/remote.js";
import { NO_SERVER_MESSAGE } from "./format.js";
import { fail, ok, type CommandOutcome } from "./outcome.js";

const DEVICE_ID = /^[A-Za-z0-9_-]{16}$/;

type PairedDevice = ListSessionsOutput["sessions"][number];

/** Runs a terminal picker (fzf) with `input` on its stdin: its exit code and what it printed. */
export type Picker = (
	command: string,
	args: string[],
	input: string,
) => Promise<{ code: number; stdout: string }>;

export const FZF_MISSING_MESSAGE = "fzf not found (brew install fzf)";

/** How the operator's choice ended: a device id, no choice (cancelled, no match), or no fzf. */
export type PickOutcome =
	{ kind: "chosen"; id: string } | { kind: "cancelled" } | { kind: "fzf-missing" };

const PICKER_COLUMNS = ["DEVICE", "FROM", "CONNECTED", "THIS COMPUTER", "LAST REFRESH"];

/** Connected first, then on this computer, then the most recently refreshed. */
function pickerOrder(left: PairedDevice, right: PairedDevice): number {
	if (left.connected !== right.connected) return left.connected ? -1 : 1;
	if (left.thisComputer !== right.thisComputer) return left.thisComputer ? -1 : 1;
	return (right.lastRefreshAt ?? "").localeCompare(left.lastRefreshAt ?? "");
}

function field(text: string): string {
	return text.replace(/[\t\r\n]+/g, " ");
}

/**
 * Has the operator choose one of the redeemed pairings in `sessions` with fzf, matching on its
 * label and the address it paired from (the id is hidden). Shared by `devices pick` and `open`.
 */
export async function pickDevice(
	sessions: PairedDevice[],
	options: { connected?: boolean },
	picker: Picker,
): Promise<PickOutcome> {
	const candidates = sessions
		.filter((session) => session.state === "active" && (!options.connected || session.connected))
		.sort(pickerOrder);
	if (candidates.length === 0) return { kind: "cancelled" };
	const input = candidates
		.map((session) =>
			[
				session.id,
				field(session.label),
				field(session.redeemedFrom ?? "-"),
				session.connected ? "connected" : "-",
				session.thisComputer ? "this computer" : "-",
				shortTime(session.lastRefreshAt),
			].join("\t"),
		)
		.join("\n");
	const answer = await picker(
		"fzf",
		[
			"--delimiter",
			"\\t",
			"--with-nth",
			"2..",
			"--header",
			PICKER_COLUMNS.join("  "),
			"--select-1",
			"--exit-0",
		],
		`${input}\n`,
	);
	if (answer.code === 127) return { kind: "fzf-missing" };
	const id = answer.stdout.split("\n")[0]?.split("\t")[0] ?? "";
	if (answer.code !== 0 || id === "") return { kind: "cancelled" };
	return { kind: "chosen", id };
}

/** A time as the table shows it: local date and time to the minute. */
function shortTime(iso: string | undefined): string {
	if (iso === undefined) return "-";
	const date = new Date(iso);
	const pad = (value: number) => String(value).padStart(2, "0");
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** `mdxserve devices list`: the paired devices and waiting pairings of the running server. */
export async function runDevices(
	options: { json?: boolean; connected?: boolean },
	deps: { server: LiveServer },
): Promise<CommandOutcome> {
	if (!deps.server.serverRunning()) return fail(NO_SERVER_MESSAGE);
	const outcome = await deps.server.remote.listSessions();
	if (outcome.kind === "unavailable")
		return fail("the running server could not be asked; see the line above");
	if (outcome.kind === "error") return fail(outcome.message);
	const pairedDevices = options.connected
		? outcome.value.sessions.filter((session) => session.connected)
		: outcome.value.sessions;
	if (options.json) return ok([JSON.stringify({ sessions: pairedDevices }, null, 2)]);
	if (pairedDevices.length === 0)
		return ok([
			options.connected
				? "No connected paired devices."
				: "No paired devices. Pair one with: mdxserve devices pair",
		]);
	const rows = [
		[
			"ID",
			"DEVICE",
			"STATE",
			"CONNECTED",
			"THIS COMPUTER",
			"PAIRED",
			"LAST REFRESH",
			"EXPIRES",
			"FROM",
		],
		...pairedDevices.map((pairedDevice) => [
			pairedDevice.id,
			pairedDevice.label,
			pairedDevice.state === "active" ? "paired" : "waiting",
			pairedDevice.connected ? "yes" : "no",
			pairedDevice.thisComputer ? "yes" : "no",
			shortTime(pairedDevice.redeemedAt),
			shortTime(pairedDevice.lastRefreshAt),
			shortTime(pairedDevice.refreshExpiresAt),
			pairedDevice.redeemedFrom ?? "-",
		]),
	];
	const widths = rows[0].map((_, column) => Math.max(...rows.map((row) => row[column].length)));
	return ok(
		rows.map((row) =>
			row
				.map((cell, column) => cell.padEnd(widths[column]))
				.join("  ")
				.trimEnd(),
		),
	);
}

/**
 * `mdxserve devices pick [--connected]`: choose a paired device with fzf and print only its id.
 * Exits non-zero with nothing on stdout when the operator cancels, nothing matches or no paired
 * device is listed.
 */
export async function runDevicesPick(
	options: { connected?: boolean },
	deps: { server: LiveServer; picker: Picker },
): Promise<CommandOutcome> {
	if (!deps.server.serverRunning()) return fail(NO_SERVER_MESSAGE);
	const outcome = await deps.server.remote.listSessions();
	if (outcome.kind === "unavailable")
		return fail("the running server could not be asked; see the line above");
	if (outcome.kind === "error") return fail(outcome.message);
	const picked = await pickDevice(outcome.value.sessions, options, deps.picker);
	switch (picked.kind) {
		case "chosen":
			return ok([picked.id]);
		case "fzf-missing":
			return fail(FZF_MISSING_MESSAGE);
		case "cancelled":
			return { exitCode: 1, stdout: [], stderr: [] };
	}
}

/** `mdxserve devices unpair <id...>` or `mdxserve devices unpair --all`. */
export async function runUnpair(
	ids: string[],
	options: { all?: boolean },
	deps: { server: LiveServer },
): Promise<CommandOutcome> {
	if (options.all ? ids.length > 0 : ids.length === 0)
		return fail("name the devices to unpair (see `mdxserve devices list`), or pass --all");
	const malformed = ids.filter((id) => !DEVICE_ID.test(id));
	if (malformed.length > 0)
		return fail(`not a device id: ${malformed.join(", ")} (see \`mdxserve devices list\`)`);
	if (!deps.server.serverRunning()) return fail(NO_SERVER_MESSAGE);
	const outcome = await deps.server.remote.revokeSessions(options.all ? { all: true } : { ids });
	if (outcome.kind === "unavailable")
		return fail("the running server could not be asked; see the line above");
	if (outcome.kind === "error") return fail(outcome.message);
	const { ended } = outcome.value;
	const missing = ids.filter((id) => !ended.includes(id));
	const lines = ended.length === 0 ? ["Nothing was paired."] : ended.map((id) => `Unpaired ${id}`);
	if (missing.length > 0)
		return {
			exitCode: 1,
			stdout: lines,
			stderr: missing.map((id) => `mdxserve: no paired device ${id}`),
		};
	return ok(lines);
}
