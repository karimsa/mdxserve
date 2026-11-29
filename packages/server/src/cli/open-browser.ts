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
