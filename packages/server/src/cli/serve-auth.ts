import type { ConfigService } from "../config/service.js";

/**
 * The auth mode `serve` starts with: the `--auth` flag, else `defaultAuthMode` in the config
 * (`code` unless changed). A config that is not valid stops the start. A running server never
 * switches: nothing reads the setting again after this.
 */
export function serveAuthMode(
	flag: string | undefined,
	config: ConfigService,
): { kind: "ok"; auth: string } | { kind: "error"; message: string } {
	const loaded = config.load();
	if (loaded.kind !== "ok") return loaded;
	return { kind: "ok", auth: flag ?? config.current().defaultAuthMode };
}
