import { privateFile, type PrivateFileOptions } from "./private-file.js";

/** The CLI credential's file name in `MDXSERVE_HOME`. */
const CLI_CREDENTIAL_NAME = "cli-credential";
const SECRET_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/**
 * The CLI credential (Q6 as decided): a random secret a server start, in either auth mode, writes to
 * `MDXSERVE_HOME/cli-credential` and deletes on a clean exit, with the signing key file's rules.
 * A CLI verb reads it and presents it on a same-machine connection.
 */
export function cliCredentialFile(home: string, options: PrivateFileOptions = {}) {
	const file = privateFile(home, CLI_CREDENTIAL_NAME, "the CLI credential", options);
	const openMessage = (mode: number) =>
		`the CLI credential ${file.path} can be read by other users (mode 0${(mode & 0o777).toString(8)}), so it is not used. Restart the server to write a new one`;
	return {
		path: file.path,
		/** Replace the file with `secret`, at a server start. */
		write: (secret: string) => file.write(secret, true),
		read():
			| { kind: "ok"; secret: string }
			| { kind: "absent" }
			| { kind: "unavailable"; message: string } {
			const read = file.read(openMessage);
			if (read.kind !== "ok") return read;
			return SECRET_PATTERN.test(read.content)
				? { kind: "ok", secret: read.content }
				: {
						kind: "unavailable",
						message: `the CLI credential ${file.path} is not one this server wrote`,
					};
		},
		remove: () => file.remove(),
	};
}
