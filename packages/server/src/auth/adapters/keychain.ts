import os from "node:os";
import { runProcess } from "../../infra/process-runner.js";
import type { SigningKeyStore } from "../key-store.js";

/** Always this binary, never one found on `PATH`. */
const SECURITY = "/usr/bin/security";
/**
 * The keychain item's service; its account is the server id.
 * @internal Exported for its tests.
 */
export const KEYCHAIN_SERVICE = "mdxserve.signing-key";
const KEYCHAIN_LABEL = "mdxserve signing key";
const TIMEOUT_MS = 5000;
/** `security`'s exit status for an item that is not in the keychain. */
const NOT_FOUND = 44;
/** What may appear in the one line `security -i` reads, so that nothing needs quoting. */
const SAFE_ACCOUNT = /^[A-Za-z0-9-]{1,64}$/;
const SAFE_SECRET = /^v1\.[A-Za-z0-9_-]{8}\.[A-Za-z0-9_-]+$/;

/** Runs `security` and returns its status and output; throws when it cannot run or time runs out. */
export type SecurityRunner = (
	args: string[],
	input: string | undefined,
) => Promise<{ code: number; stdout: string; stderr: string }>;

function defaultRunner(): SecurityRunner {
	return (args, input) =>
		runProcess(SECURITY, args, {
			cwd: os.homedir(),
			input,
			signal: new AbortController().signal,
			timeoutMs: TIMEOUT_MS,
			maxBytes: 64 * 1024,
		});
}

/** `security`'s message, one line, without anything that looks like the secret. */
function messageOf(stderr: string, code: number, secret?: string): string {
	let text = stderr.trim().split("\n").join(" ").slice(0, 300);
	if (secret) text = text.replaceAll(secret, "<secret>");
	return text.length > 0 ? `${text} (exit ${code})` : `security exited with ${code}`;
}

/**
 * The signing key as a generic password in the login keychain, through `/usr/bin/security`
 * with a 5 second limit. The secret is read from `security`'s stdout and written through
 * `security -i` on stdin, so it is never a process argument (K7). Off macOS it is
 * `unavailable` without running anything.
 */
export function keychainStore(
	options: { platform?: NodeJS.Platform; run?: SecurityRunner } = {},
): SigningKeyStore {
	const platform = options.platform ?? process.platform;
	const run = options.run ?? defaultRunner();
	const unsupported = {
		kind: "unavailable" as const,
		message: "there is no macOS keychain on this system",
	};

	async function attempt(
		args: string[],
		input?: string,
	): Promise<
		{ code: number; stdout: string; stderr: string } | { kind: "unavailable"; message: string }
	> {
		try {
			return await run(args, input);
		} catch (error) {
			const timedOut = error instanceof Error && /timed out/i.test(error.message);
			return {
				kind: "unavailable",
				message: timedOut
					? `security did not answer within ${TIMEOUT_MS / 1000} seconds`
					: "security could not be started",
			};
		}
	}

	return {
		location: "macOS keychain",
		async load(account) {
			if (platform !== "darwin") return unsupported;
			if (!SAFE_ACCOUNT.test(account)) return { kind: "unavailable", message: "invalid server id" };
			const result = await attempt([
				"find-generic-password",
				"-s",
				KEYCHAIN_SERVICE,
				"-a",
				account,
				"-w",
			]);
			if ("kind" in result) return result;
			if (result.code === NOT_FOUND) return { kind: "absent" };
			if (result.code !== 0)
				return { kind: "unavailable", message: messageOf(result.stderr, result.code) };
			const secret = result.stdout.trim();
			return secret.length > 0 ? { kind: "ok", secret } : { kind: "absent" };
		},
		async save(account, secret, saveOptions = {}) {
			if (platform !== "darwin") return unsupported;
			if (!SAFE_ACCOUNT.test(account) || !SAFE_SECRET.test(secret)) {
				return { kind: "unavailable", message: "refusing to write a malformed keychain item" };
			}
			const flags = saveOptions.replace ? ["-U"] : [];
			const command = [
				"add-generic-password",
				...flags,
				"-s",
				KEYCHAIN_SERVICE,
				"-a",
				account,
				"-l",
				`"${KEYCHAIN_LABEL}"`,
				"-w",
				secret,
			].join(" ");
			const result = await attempt(["-i"], `${command}\n`);
			if ("kind" in result) return result;
			if (result.code !== 0) {
				return { kind: "unavailable", message: messageOf(result.stderr, result.code, secret) };
			}
			return { kind: "ok" };
		},
		async remove(account) {
			if (platform !== "darwin") return unsupported;
			if (!SAFE_ACCOUNT.test(account)) return { kind: "unavailable", message: "invalid server id" };
			const result = await attempt([
				"delete-generic-password",
				"-s",
				KEYCHAIN_SERVICE,
				"-a",
				account,
			]);
			if ("kind" in result) return result;
			if (result.code !== 0 && result.code !== NOT_FOUND) {
				return { kind: "unavailable", message: messageOf(result.stderr, result.code) };
			}
			return { kind: "ok" };
		},
	};
}
