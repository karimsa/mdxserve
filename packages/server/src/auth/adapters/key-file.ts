import type { SigningKeyStore } from "../key-store.js";
import { privateFile, type PrivateFileOptions } from "./private-file.js";

function refusedMessage(file: string, mode: number): string {
	return [
		`the signing key file ${file} can be read by other users (mode 0${(mode & 0o777).toString(8)}), so it is not used.`,
		`  If nobody else uses this computer:  chmod 600 ${file}`,
		"  To replace the key (every device pairs again):  mdxserve devices rotate-key",
	].join("\n");
}

/**
 * The signing key in `MDXSERVE_HOME/<name>` (`auth-key` for auth mode `code`, `auth-key-open`
 * for `open`), with the rules of `private-file.ts`: 0600 in a
 * 0700 directory (K4); open, linked or foreign files refused, never repaired (K5).
 */
export function keyFileStore(
	home: string,
	name: string,
	options: PrivateFileOptions = {},
): SigningKeyStore {
	const file = privateFile(home, name, "the signing key file", options);
	return {
		location: file.path,
		async load() {
			const read = file.read((mode) => refusedMessage(file.path, mode));
			return read.kind === "ok" ? { kind: "ok", secret: read.content } : read;
		},
		async save(_account, secret, saveOptions = {}) {
			return file.write(secret, saveOptions.replace === true);
		},
		async remove() {
			return file.remove();
		},
	};
}
