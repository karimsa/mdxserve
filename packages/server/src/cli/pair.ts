import { buildPairUrl } from "@mdxserve/shared/pairing";
import type { LiveServer } from "../servers/mounted-roots.js";
import type { BrowserOpener } from "./open-browser.js";
import { NO_SERVER_MESSAGE } from "./format.js";
import { fail, ok, type CommandOutcome } from "./outcome.js";

export interface PairOptions {
	open?: boolean;
	origin?: string;
	name?: string;
	wait?: boolean;
	json?: boolean;
}

export interface PairDeps {
	server: LiveServer;
	/** The loopback URL the banner prints, when a server is registered. */
	localUrl: () => string | undefined;
	open: BrowserOpener;
	/** Prints a line as soon as it is known, before the wait. */
	write: (line: string) => void;
	sleep: (ms: number) => Promise<void>;
	/** Milliseconds, for the wait. */
	now: () => number;
}

const POLL_MS = 1000;

/** `--origin`: an `http` or `https` origin with no user, password, path, query or fragment. */
function parseOrigin(value: string): string | undefined {
	let url: URL;
	try {
		url = new URL(value);
	} catch {
		return undefined;
	}
	if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
	if (
		url.username ||
		url.password ||
		url.search ||
		url.hash ||
		(url.pathname !== "/" && url.pathname !== "")
	) {
		return undefined;
	}
	return url.origin;
}

/**
 * `mdxserve pair`: ask the running server for a pairing, print its link (or open it in this
 * computer's browser with `--open`), and wait until a device redeems it or its 10 minutes pass.
 */
export async function runPair(options: PairOptions, deps: PairDeps): Promise<CommandOutcome> {
	if (!deps.server.serverRunning()) return fail(NO_SERVER_MESSAGE);
	const explicitOrigin = options.origin === undefined ? undefined : parseOrigin(options.origin);
	if (options.origin !== undefined && explicitOrigin === undefined) {
		return fail(
			`invalid --origin ${JSON.stringify(options.origin)}; give an origin such as https://box.example.ts.net`,
		);
	}
	const info = await deps.server.remote.serverInfo();
	if (info.kind === "unavailable")
		return fail("the running server did not answer; is it still starting?");
	if (info.kind === "error") return fail(info.message);
	const localUrl = deps.localUrl();
	if ((info.value.auth ?? "none") !== "jwt") {
		return ok(["This server needs no pairing.", ...(localUrl ? [`Open ${localUrl}`] : [])]);
	}
	const origin =
		explicitOrigin ?? (options.open ? localUrl : (info.value.tailnetUrls[0] ?? localUrl));
	if (origin === undefined) return fail(NO_SERVER_MESSAGE);

	const created = await deps.server.remote.createPairing(options.name);
	if (created.kind === "unavailable") {
		return fail(
			"could not start a pairing: the CLI credential could not be read, or the server did not answer",
		);
	}
	if (created.kind === "error") return fail(created.message);
	const { sessionId, expiresInSeconds } = created.value;
	const url = buildPairUrl(origin, created.value.code);

	if (options.json) return ok([JSON.stringify({ url, sessionId, expiresInSeconds })]);
	if (options.open) {
		const opened = await deps.open(url);
		if (opened.kind !== "ok") {
			deps.write(url);
			return fail(opened.message);
		}
		deps.write(`Opened the pairing page in this computer's browser (${origin}).`);
	} else {
		deps.write("Open this link on the device to pair. It works once, for 10 minutes:");
		deps.write("");
		deps.write(url);
		deps.write("");
	}
	if (options.wait === false) return ok([]);

	deps.write("Waiting for the device…");
	const deadline = deps.now() + expiresInSeconds * 1000;
	while (deps.now() < deadline) {
		await deps.sleep(POLL_MS);
		const status = await deps.server.remote.pairingStatus(sessionId);
		if (status.kind === "error") return fail(status.message);
		if (status.kind === "unavailable") continue;
		const { state, label, redeemedFrom } = status.value;
		if (state === "paired") {
			return ok([`Paired: ${label ?? "a device"}${redeemedFrom ? ` (${redeemedFrom})` : ""}`]);
		}
		if (state === "ended") return fail("The pairing was ended before it was used.");
		if (state === "expired") break;
	}
	return fail("Nobody used the code. Run `mdxserve pair` again.");
}
