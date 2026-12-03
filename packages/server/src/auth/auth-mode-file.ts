import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { AUTH_MODES, type AuthMode } from "@mdxserve/shared/auth-mode";

/** Where `openAuth` records the auth mode the last successful start ran in. */
export interface AuthModeRecord {
	/** The recorded mode; `undefined` when there is no record or it cannot be read or parsed. */
	load(): AuthMode | undefined;
	save(mode: AuthMode): { kind: "ok" } | { kind: "unavailable"; message: string };
}

const recordSchema = z.strictObject({ v: z.literal(1), mode: z.enum(AUTH_MODES) });

/** `MDXSERVE_HOME/auth-mode`: `{ "v": 1, "mode": "code" | "open" }`, mode 0600, written through a rename. Holds no secret. */
export function authModeFile(home: string): AuthModeRecord {
	const file = path.join(home, "auth-mode");
	return {
		load() {
			try {
				const parsed = recordSchema.safeParse(JSON.parse(fs.readFileSync(file, "utf8")));
				return parsed.success ? parsed.data.mode : undefined;
			} catch {
				return undefined;
			}
		},
		save(mode) {
			const temporary = `${file}.${randomUUID()}.tmp`;
			try {
				fs.mkdirSync(home, { recursive: true, mode: 0o700 });
				fs.writeFileSync(temporary, `${JSON.stringify({ v: 1, mode })}\n`, {
					mode: 0o600,
					flag: "wx",
				});
				fs.renameSync(temporary, file);
				return { kind: "ok" };
			} catch (error) {
				return {
					kind: "unavailable",
					message: `could not write ${file} (${(error as NodeJS.ErrnoException).code ?? String(error)})`,
				};
			} finally {
				if (fs.existsSync(temporary)) fs.rmSync(temporary, { force: true });
			}
		},
	};
}
