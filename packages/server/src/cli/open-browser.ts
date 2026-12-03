import os from "node:os";
import { runProcess } from "../infra/process-runner.js";

/** Opens a URL in the operator's default browser. */
export type BrowserOpener = (
	url: string,
) => Promise<{ kind: "ok" } | { kind: "error"; message: string }>;

/** Printable ASCII with no quote or backslash, so the URL can sit in an AppleScript string. */
const SCRIPT_SAFE_URL = /^[\x21\x23-\x5b\x5d-\x7e]+$/;

/**
 * Open `url` with `osascript`'s `open location`, the script on stdin: a pairing URL carries
 * tokens, and a process argument is visible to every process on the computer. macOS only.
 */
export function defaultBrowserOpener(platform: NodeJS.Platform = process.platform): BrowserOpener {
	return async (url) => {
		if (platform !== "darwin") {
			return {
				kind: "error",
				message: "--open works on macOS only; open the URL above in a browser",
			};
		}
		if (!SCRIPT_SAFE_URL.test(url))
			return { kind: "error", message: "the pairing URL cannot be opened safely" };
		try {
			const result = await runProcess("/usr/bin/osascript", [], {
				cwd: os.homedir(),
				input: `open location "${url}"\n`,
				signal: new AbortController().signal,
				timeoutMs: 10_000,
			});
			if (result.code === 0) return { kind: "ok" };
			return {
				kind: "error",
				message: `the browser could not be opened: ${result.stderr.trim() || `osascript exited with ${result.code}`}`,
			};
		} catch {
			return { kind: "error", message: "the browser could not be opened" };
		}
	};
}

/** The browsers `mdxserve open` names, as `open -a` knows their apps. */
export const BROWSER_APPS = {
	chrome: "Google Chrome",
	safari: "Safari",
	edge: "Microsoft Edge",
	firefox: "Firefox",
} as const;

type BrowserApp = (typeof BROWSER_APPS)[keyof typeof BROWSER_APPS];

/**
 * Opens a document's URL in `app`, or in the default browser when `app` is absent or not
 * installed. Answers where it opened: `app`, or `default`.
 */
export type DocumentOpener = (
	url: string,
	app: BrowserApp | undefined,
) => Promise<{ kind: "ok"; openedIn: BrowserApp | "default" } | { kind: "error"; message: string }>;

/** Run `/usr/bin/open` with `args`; true when it exited 0 (`open -a` exits 1 for an app it cannot find). */
async function runOpenCommand(args: string[]): Promise<boolean> {
	try {
		const result = await runProcess("/usr/bin/open", args, {
			cwd: os.homedir(),
			signal: new AbortController().signal,
			timeoutMs: 10_000,
		});
		return result.code === 0;
	} catch {
		return false;
	}
}

/**
 * `/usr/bin/open -a <app> <url>`, falling back to `/usr/bin/open <url>`. The URL is only a
 * document's route, with no token, so it may be a process argument. macOS only.
 */
export function defaultDocumentOpener(
	platform: NodeJS.Platform = process.platform,
	run: (args: string[]) => Promise<boolean> = runOpenCommand,
): DocumentOpener {
	return async (url, app) => {
		if (platform !== "darwin") {
			return { kind: "error", message: `opening a browser works on macOS only; open ${url}` };
		}
		if (app !== undefined && (await run(["-a", app, url]))) return { kind: "ok", openedIn: app };
		if (await run([url])) return { kind: "ok", openedIn: "default" };
		return { kind: "error", message: `the browser could not be opened; open ${url}` };
	};
}
