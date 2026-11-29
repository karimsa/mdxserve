import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

/**
 * The rules for a secret kept in a file in `MDXSERVE_HOME` (the signing key file, the CLI
 * credential): mode 0600 in a 0700 directory. Reading refuses a symbolic link or anything but
 * a regular file, a file of another user, and one that group or others can read or write; it
 * never repairs the file. An open `MDXSERVE_HOME` is set to 0700, with one line through `warn`.
 * On Windows the mode and owner checks are skipped.
 */
export interface PrivateFileOptions {
	platform?: NodeJS.Platform;
	uid?: number;
	warn?: (line: string) => void;
}

export type PrivateFileRead =
	{ kind: "ok"; content: string } | { kind: "absent" } | { kind: "unavailable"; message: string };

const MAX_SECRET_BYTES = 4096;

function errorText(error: unknown): string {
	return (
		(error as NodeJS.ErrnoException).code ??
		(error instanceof Error ? error.message : String(error))
	);
}

/** A file in `home` that holds one secret, described in messages as `what` ("the signing key file"). */
export function privateFile(
	home: string,
	name: string,
	what: string,
	options: PrivateFileOptions = {},
) {
	const platform = options.platform ?? process.platform;
	const posix = platform !== "win32";
	const uid = options.uid ?? (posix ? process.getuid?.() : undefined);
	const warn = options.warn ?? ((line: string) => console.error(line));
	const file = path.join(home, name);

	function closeHome(): void {
		if (!posix) return;
		const stat = fs.statSync(home);
		if ((stat.mode & 0o077) !== 0) {
			fs.chmodSync(home, 0o700);
			warn(`mdxserve: ${home} could be entered by other users; set it to mode 0700`);
		}
	}

	return {
		path: file,
		/** The trimmed content, never echoed in a message. */
		read(openMessage: (mode: number) => string): PrivateFileRead {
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
						message: `${what} ${file} is a symbolic link, so it is not used`,
					};
				}
				return {
					kind: "unavailable",
					message: `could not read ${what} ${file} (${errorText(error)})`,
				};
			}
			try {
				const stat = fs.fstatSync(descriptor);
				if (!stat.isFile()) {
					return {
						kind: "unavailable",
						message: `${what} ${file} is not a regular file, so it is not used`,
					};
				}
				if (posix && uid !== undefined && stat.uid !== uid) {
					return {
						kind: "unavailable",
						message: `${what} ${file} belongs to another user (uid ${stat.uid}), so it is not used`,
					};
				}
				if (posix && (stat.mode & 0o077) !== 0)
					return { kind: "unavailable", message: openMessage(stat.mode) };
				if (stat.size > MAX_SECRET_BYTES) {
					return { kind: "unavailable", message: `${what} ${file} is too large to hold a secret` };
				}
				const content = fs.readFileSync(descriptor, "utf8").trim();
				closeHome();
				return content.length > 0 ? { kind: "ok", content } : { kind: "absent" };
			} catch (error) {
				return {
					kind: "unavailable",
					message: `could not read ${what} ${file} (${errorText(error)})`,
				};
			} finally {
				fs.closeSync(descriptor);
			}
		},
		/** Write `content` through a temporary file and a rename; without `replace`, never over an existing file. */
		write(
			content: string,
			replace: boolean,
		): { kind: "ok" } | { kind: "unavailable"; message: string } {
			const temporary = path.join(home, `${name}.${randomUUID()}.tmp`);
			try {
				fs.mkdirSync(home, { recursive: true, mode: 0o700 });
				closeHome();
				if (!replace && fs.lstatSync(file, { throwIfNoEntry: false })) {
					return { kind: "unavailable", message: `${what} ${file} already exists` };
				}
				fs.writeFileSync(temporary, `${content}\n`, { mode: 0o600, flag: "wx" });
				// rename replaces whatever is at the path, a symbolic link included, without following it.
				fs.renameSync(temporary, file);
				return { kind: "ok" };
			} catch (error) {
				return {
					kind: "unavailable",
					message: `could not write ${what} ${file} (${errorText(error)})`,
				};
			} finally {
				fs.rmSync(temporary, { force: true });
			}
		},
		remove(): { kind: "ok" } | { kind: "unavailable"; message: string } {
			try {
				fs.rmSync(file, { force: true });
				return { kind: "ok" };
			} catch (error) {
				return {
					kind: "unavailable",
					message: `could not delete ${what} ${file} (${errorText(error)})`,
				};
			}
		},
	};
}
