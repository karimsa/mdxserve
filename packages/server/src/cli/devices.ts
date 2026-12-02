import type { LiveServer } from "../servers/mounted-roots.js";
import { NO_SERVER_MESSAGE } from "./format.js";
import { fail, ok, type CommandOutcome } from "./outcome.js";

const NOT_PAIRING = "this server runs with --auth none";
const DEVICE_ID = /^[A-Za-z0-9_-]{16}$/;

/** A time as the table shows it: local date and time to the minute. */
function shortTime(iso: string | undefined): string {
	if (iso === undefined) return "-";
	const date = new Date(iso);
	const pad = (value: number) => String(value).padStart(2, "0");
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** `mdxserve devices list`: the paired devices and waiting pairings of the running server. */
export async function runDevices(
	options: { json?: boolean },
	deps: { server: LiveServer },
): Promise<CommandOutcome> {
	if (!deps.server.serverRunning()) return fail(NO_SERVER_MESSAGE);
	const outcome = await deps.server.remote.listSessions();
	if (outcome.kind === "unavailable")
		return fail("the running server could not be asked; see the line above");
	if (outcome.kind === "error")
		return fail(
			outcome.message === NOT_PAIRING ? `${NOT_PAIRING}, so nothing is paired` : outcome.message,
		);
	const { sessions: pairedDevices } = outcome.value;
	if (options.json) return ok([JSON.stringify(outcome.value, null, 2)]);
	if (pairedDevices.length === 0) return ok(["No paired devices. Pair one with: mdxserve pair"]);
	const rows = [
		["ID", "DEVICE", "STATE", "PAIRED", "LAST REFRESH", "EXPIRES", "FROM"],
		...pairedDevices.map((pairedDevice) => [
			pairedDevice.id,
			pairedDevice.label,
			pairedDevice.state === "active" ? "paired" : "waiting",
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
