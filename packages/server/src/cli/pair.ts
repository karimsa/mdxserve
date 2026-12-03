import { pairingKindOf } from "@mdxserve/shared/auth-mode";
import { buildAddressUrl, buildPairUrl } from "@mdxserve/shared/pairing";
import type { LiveServer } from "../servers/mounted-roots.js";
import type { ServerRecord } from "../servers/server-registry.js";
import { serverBaseUrl } from "../servers/remote.js";
import {
	reachableOrigins,
	shareOrigin,
	type NetworkInterfaces,
	type ReachableOrigin,
} from "../discovery/addresses.js";
import { drawQr, qrSize, type TerminalSize } from "./qr-render.js";
import type { BrowserOpener } from "./open-browser.js";
import { NO_SERVER_MESSAGE } from "./format.js";
import { fail, ok, type CommandOutcome } from "./outcome.js";

export interface PairOptions {
	open?: boolean;
	origin?: string;
	/** Use the LAN address even when there is a tailnet one. */
	lan?: boolean;
	/** Print the code even when the terminal looks too small for it. */
	force?: boolean;
	name?: string;
	wait?: boolean;
	json?: boolean;
}

export interface PairDeps {
	server: LiveServer;
	/** The registry row of the running server: where it listens. */
	record: () => ServerRecord | undefined;
	interfaces: NetworkInterfaces;
	/** The terminal's size, or undefined when stdout is not one. */
	terminal: TerminalSize | undefined;
	/** Whether the code may be drawn in colour (a colour terminal, no NO_COLOR). */
	color: boolean;
	open: BrowserOpener;
	/** Prints a line as soon as it is known, before the wait. */
	write: (line: string) => void;
	sleep: (ms: number) => Promise<void>;
	/** Milliseconds, for the wait. */
	now: () => number;
}

const POLL_MS = 1000;
/** As long as every pairing code, for measuring a link before the pairing exists. */
const CODE_PLACEHOLDER = "A".repeat(22);
const WAITING = "Waiting for the device…";

const NO_LAN_MESSAGE =
	"this server listens only on this computer, so it has no LAN address. Start it with --host to listen on the network, or leave out --lan.";

/** W1/W2: a plain HTTP link on the network can be read and used by a device in the middle. */
const PLAIN_HTTP_WARNING = [
	"Not encrypted: this link is plain HTTP on your network. A device on the network path can read",
	"it and pair before you do, and read what is sent after. Prefer the https:// address of",
	"tailscale serve, which the server prints at startup.",
];

const HINTS: Record<ReachableOrigin["via"] | "local", string> = {
	tailnet: "Scan it with the mdxserve app or the camera of a device on your tailnet.",
	lan: "Scan it with the mdxserve app or the camera of a device on the same network.",
	local:
		"Only this computer can open this link: the server listens on loopback and no tailscale serve address reaches it.",
};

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
 * `mdxserve devices pair`: ask the running server for a pairing, print its link (or open it in this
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
	const record = deps.record();
	if (record === undefined) return fail(NO_SERVER_MESSAGE);
	const localUrl = serverBaseUrl(record);
	const origins = reachableOrigins({
		boundHost: record.host,
		port: record.port,
		tailnetAddresses: info.value.tailnetUrls,
		interfaces: deps.interfaces,
	});

	const kind = pairingKindOf(info.value.auth);
	if (kind !== "code") {
		// Mode `open` (or `none`, from a server before it): the plain address, with the server id,
		// for the app to add (no secret in it). Opening it pairs the browser. Never `createPairing`.
		const heading =
			kind === "open"
				? `Any browser or phone that opens this address pairs with ${info.value.name}`
				: "This server needs no pairing.";
		// `--open` is this computer's browser: the loopback address, as for a pairing link, so the
		// browser pairs on this computer and `mdxserve open` can choose it.
		const chosen =
			explicitOrigin === undefined && !options.open
				? shareOrigin(origins, { preferLan: options.lan === true })
				: undefined;
		if (chosen?.kind === "no-lan") return fail(NO_LAN_MESSAGE);
		// `--origin` names the address the code carries, as for a pairing link.
		const address = explicitOrigin ?? (chosen?.kind === "ok" ? chosen.origin.url : localUrl);
		const code = buildAddressUrl({ origin: address, serverId: info.value.id });
		if (options.json) return ok([JSON.stringify({ url: address })]);
		if (options.open) {
			const opened = await deps.open(address);
			if (opened.kind !== "ok") {
				deps.write(address);
				return fail(opened.message);
			}
			return ok([`Opened ${address} in this computer's browser.`]);
		}
		const lines = (color: boolean) => [heading, "", ...drawQr(code, color), "", `Open ${address}`];
		// Measured without colour: the escape codes take no room on screen.
		const tooSmall =
			deps.terminal && !options.force ? sizeProblem(code, lines(false), deps.terminal) : undefined;
		return tooSmall === undefined ? ok(lines(deps.color)) : fail(tooSmall);
	}

	let origin: string;
	let via: ReachableOrigin["via"] | "local" | "given";
	if (explicitOrigin !== undefined) {
		origin = explicitOrigin;
		via = "given";
	} else if (options.open) {
		origin = localUrl;
		via = "local";
	} else {
		const chosen = shareOrigin(origins, { preferLan: options.lan === true });
		if (chosen.kind === "no-lan") return fail(NO_LAN_MESSAGE);
		origin = chosen.kind === "ok" ? chosen.origin.url : localUrl;
		via = chosen.kind === "ok" ? chosen.origin.via : "local";
	}

	// Measured before the pairing exists, so a code that does not fit wastes none.
	const drawCode = !options.json && !options.open;
	if (drawCode && deps.terminal && !options.force) {
		const placeholder = buildPairUrl(origin, CODE_PLACEHOLDER);
		const lines = codeLines(placeholder, origin, via, false);
		if (options.wait !== false) lines.push(WAITING);
		const tooSmall = sizeProblem(placeholder, lines, deps.terminal);
		if (tooSmall !== undefined) return fail(tooSmall);
	}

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
		for (const line of codeLines(url, origin, via, deps.color)) deps.write(line);
	}
	if (options.wait === false) return ok([]);

	deps.write(WAITING);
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
	return fail("Nobody used the code. Run `mdxserve devices pair` again.");
}

/**
 * Why `lines` (a code of `text` among other lines) does not fit `terminal`, or undefined when it
 * does: the code must not wrap, and every line, wrapped at the terminal's width, must stay on
 * screen while the command waits.
 */
function sizeProblem(
	text: string,
	lines: readonly string[],
	terminal: TerminalSize,
): string | undefined {
	const { columns, rows } = terminal;
	const width = qrSize(text).columns;
	const height = lines.reduce(
		(total, line) => total + Math.max(1, Math.ceil([...line].length / columns)),
		0,
	);
	if (width <= columns && height <= rows) return undefined;
	return `the code needs ${width} columns by ${height} lines and this terminal has ${columns} by ${rows}. Enlarge the window, or run with --force, or --json for the link alone`;
}

/** What `pair` prints for a link: the instruction, the code, the link, any warning and the hint. */
function codeLines(
	url: string,
	origin: string,
	via: ReachableOrigin["via"] | "local" | "given",
	color: boolean,
): string[] {
	const lines = [
		"Scan this code, or open the link, on the device to pair. It works once, for 10 minutes.",
		"",
		...drawQr(url, color),
		"",
		url,
	];
	if (via === "lan" || (via === "given" && origin.startsWith("http:") && !isLocalOrigin(origin))) {
		lines.push(...PLAIN_HTTP_WARNING);
	}
	if (via === "tailnet" || via === "lan" || via === "local") lines.push(HINTS[via]);
	lines.push("");
	return lines;
}

/** Whether `origin` names this computer (loopback), where plain HTTP crosses no network. */
function isLocalOrigin(origin: string): boolean {
	const host = new URL(origin).hostname;
	return host === "localhost" || host === "127.0.0.1" || host === "[::1]";
}
