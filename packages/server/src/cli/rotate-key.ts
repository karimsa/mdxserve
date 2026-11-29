import type { LiveServer } from "../servers/mounted-roots.js";
import { fail, ok, type CommandOutcome } from "./outcome.js";

const DONE = "Every device and browser must pair again: mdxserve pair";

/**
 * `mdxserve auth rotate-key`: replace the signing key. A running server in auth mode jwt does
 * it itself (`rotateSigningKey`), so it drops every session and connection at once; with no
 * such server the key is replaced in its store directly.
 */
export async function runRotateKey(deps: {
	server: LiveServer;
	offline: () => Promise<{ kind: "ok"; keyId: string } | { kind: "error"; message: string }>;
}): Promise<CommandOutcome> {
	if (deps.server.serverRunning()) {
		const info = await deps.server.remote.serverInfo();
		if (info.kind === "ok" && info.value.auth === "jwt") {
			const rotated = await deps.server.remote.rotateSigningKey();
			if (rotated.kind === "error") return fail(rotated.message);
			if (rotated.kind === "unavailable") {
				return fail("the running server could not be asked, so the key was not replaced");
			}
			return ok([`New signing key ${rotated.value.keyId}. ${DONE}`]);
		}
		if (info.kind !== "ok")
			return fail("the running server did not answer, so the key was not replaced");
	}
	const rotated = await deps.offline();
	if (rotated.kind === "error") return fail(rotated.message);
	return ok([`New signing key ${rotated.keyId}. ${DONE}`]);
}
