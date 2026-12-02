import { randomUUID } from "node:crypto";
import type { ConfigService } from "../config/service.js";

/**
 * The server's id: `serverId` in the config, or created and written there the first time. Every
 * other key in the file is kept. A `serverId` that is not a UUID never gets this far: the config
 * does not load, because replacing it would make every app that knows this server see a
 * different one.
 */
export function readOrCreateServerId(
	config: ConfigService,
): { kind: "ok"; id: string } | { kind: "error"; message: string } {
	const stored = config.current().serverId;
	if (stored !== undefined) return { kind: "ok", id: stored };
	const id = randomUUID();
	const written = config.update((raw) => ({ ...raw, serverId: raw.serverId ?? id }));
	if (written.kind !== "ok")
		return { kind: "error", message: `could not write the server id: ${written.message}` };
	// Another process may have written one first; the file's id is the server's.
	return { kind: "ok", id: config.current().serverId ?? id };
}

/** The server id in a loaded config, without creating one; undefined when there is none. */
export function readServerId(config: ConfigService): string | undefined {
	return config.current().serverId;
}
