import type { LiveServer } from "../servers/mounted-roots.js";
import type { AcquireOutcome } from "../servers/server-lock.js";
import { fail, ok, type CommandOutcome } from "./outcome.js";

const DONE = "Every device and browser must pair again: mdxserve devices pair";

/**
 * `mdxserve devices rotate-key`: replace the signing key. A running server does it itself
 * (`rotateSigningKey`), so it drops every paired device and connection at once; with no
 * such server the key is replaced in its store directly, holding the server lock, so a server
 * that is starting cannot load the old key in between.
 */
export async function runRotateKey(deps: {
	server: LiveServer;
	offline: () => Promise<
		{ kind: "ok"; rotated: { mode: string; keyId: string }[] } | { kind: "error"; message: string }
	>;
	lock: { acquire(): AcquireOutcome; release(): void };
}): Promise<CommandOutcome> {
	if (deps.server.serverRunning()) {
		const info = await deps.server.remote.serverInfo();
		if (info.kind !== "ok")
			return fail("the running server did not answer, so the key was not replaced");
		const rotated = await deps.server.remote.rotateSigningKey();
		if (rotated.kind === "error") return fail(rotated.message);
		if (rotated.kind === "unavailable") {
			return fail("the running server could not be asked, so the key was not replaced");
		}
		return ok([`New signing key ${rotated.value.keyId}. ${DONE}`]);
	}
	const acquired = deps.lock.acquire();
	if (acquired.kind === "held") {
		return fail(
			`a server is starting (pid ${acquired.pid}), so the key was not replaced; run this again once it is up`,
		);
	}
	if (acquired.kind === "error") return fail(acquired.message);
	let rotated: Awaited<ReturnType<typeof deps.offline>>;
	try {
		rotated = await deps.offline();
	} finally {
		deps.lock.release();
	}
	if (rotated.kind === "error") return fail(rotated.message);
	if (rotated.rotated.length === 0) return ok(["There is no signing key to rotate"]);
	const keys = rotated.rotated.map((entry) => `${entry.keyId} (${entry.mode})`).join(" and ");
	return ok([`New signing key ${keys}. ${DONE}`]);
}
