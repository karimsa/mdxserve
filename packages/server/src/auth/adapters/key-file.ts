import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { SigningKeyStore } from "../key-store.js";

/** The key file's name in `MDXSERVE_HOME`. */
const KEY_FILE_NAME = "auth-key";
const MAX_SECRET_BYTES = 4096;

function refusedMessage(file: string, mode: number): string {
	return [
		`the signing key file ${file} can be read by other users (mode 0${(mode & 0o777).toString(8)}), so it is not used.`,
		`  If nobody else uses this computer:  chmod 600 ${file}`,
		"  To replace the key (every device pairs again):  mdxserve auth rotate-key",
	].join("\n");
}

function errorText(error: unknown): string {
	return (
		(error as NodeJS.ErrnoException).code ??
		(error instanceof Error ? error.message : String(error))
	);
}

/**
 * The signing key in `MDXSERVE_HOME/auth-key`: mode 0600 in a 0700 directory (K4). A file that
 * other users can read or write, a symbolic link or anything but a regular file, and a file of
 * another user are refused, never repaired (K5). An open `MDXSERVE_HOME` is set to 0700, with
 * one line through `warn`. On Windows the mode and owner checks are skipped.
 */
export function keyFileStore(
	home: string,
	options: { platform?: NodeJS.Platform; uid?: number; warn?: (line: string) => void } = {},
): SigningKeyStore {
	const platform = options.platform ?? process.platform;
	const posix = platform !== "win32";
	const uid = options.uid ?? (posix ? process.getuid?.() : undefined);
	const warn = options.warn ?? ((line: string) => console.error(line));
	const file = path.join(home, KEY_FILE_NAME);

	function closeHome(): void {
		if (!posix) return;
		const stat = fs.statSync(home);
		if ((stat.mode & 0o077) !== 0) {
			fs.chmodSync(home, 0o700);
			warn(`mdxserve: ${home} could be entered by other users; set it to mode 0700`);
		}
	}

	return {
		location: file,
		async load() {
			let descriptor: number;
			try {
				// O_NOFOLLOW: a symbolic link at the path is refused by the open itself.
				descriptor = fs.openSync(
					file,
					fs.constants.O_RDONLY | (posix ? fs.constants.O_NOFOLLOW : 0),
				);
			} catch (error) {
				const code = (error as NodeJS.ErrnoException).code;
				if (code === "ENOENT") return { kind: "absent" };
				if (code === "ELOOP" || code === "EMLINK") {
					return {
						kind: "unavailable",
						message: `the signing key file ${file} is a symbolic link, so it is not used`,
					};
				}
				return {
					kind: "unavailable",
					message: `could not read the signing key file ${file} (${errorText(error)})`,
				};
			}
			try {
				const stat = fs.fstatSync(descriptor);
				if (!stat.isFile()) {
					return {
						kind: "unavailable",
						message: `the signing key file ${file} is not a regular file, so it is not used`,
					};
				}
				if (posix && uid !== undefined && stat.uid !== uid) {
					return {
						kind: "unavailable",
						message: `the signing key file ${file} belongs to another user (uid ${stat.uid}), so it is not used`,
					};
				}
				if (posix && (stat.mode & 0o077) !== 0)
					return { kind: "unavailable", message: refusedMessage(file, stat.mode) };
				if (stat.size > MAX_SECRET_BYTES) {
					return {
						kind: "unavailable",
						message: `the signing key file ${file} is too large to be a key`,
					};
				}
				const secret = fs.readFileSync(descriptor, "utf8").trim();
				closeHome();
				return secret.length > 0 ? { kind: "ok", secret } : { kind: "absent" };
			} catch (error) {
				return {
					kind: "unavailable",
					message: `could not read the signing key file ${file} (${errorText(error)})`,
				};
			} finally {
				fs.closeSync(descriptor);
			}
		},
		async save(_account, secret, saveOptions = {}) {
			const temporary = path.join(home, `${KEY_FILE_NAME}.${randomUUID()}.tmp`);
			try {
				fs.mkdirSync(home, { recursive: true, mode: 0o700 });
				closeHome();
				if (!saveOptions.replace && fs.lstatSync(file, { throwIfNoEntry: false })) {
					return { kind: "unavailable", message: `the signing key file ${file} already exists` };
				}
				fs.writeFileSync(temporary, `${secret}\n`, { mode: 0o600, flag: "wx" });
				// rename replaces whatever is at the path, a symbolic link included, without following it.
				fs.renameSync(temporary, file);
				return { kind: "ok" };
			} catch (error) {
				return {
					kind: "unavailable",
					message: `could not write the signing key file ${file} (${errorText(error)})`,
				};
			} finally {
				fs.rmSync(temporary, { force: true });
			}
		},
		async remove() {
			try {
				fs.rmSync(file, { force: true });
				return { kind: "ok" };
			} catch (error) {
				return {
					kind: "unavailable",
					message: `could not delete the signing key file ${file} (${errorText(error)})`,
				};
			}
		},
	};
}
