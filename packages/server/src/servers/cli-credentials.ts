import { cliCredentialFile } from "../auth/adapters/cli-credential.js";
import { mdxserveHome } from "./server-registry.js";

/** The `Authorization` scheme of the CLI credential, apart from `Bearer` tokens. */
const CLI_AUTH_SCHEME = "MdxserveCli";

/**
 * The CLI's proof that it runs on the server's computer as the operator: the credential the
 * server wrote to `MDXSERVE_HOME/cli-credential` at its start (Q6 as decided). It never reads
 * the signing key. Read once per process; `header()` is undefined when it cannot be read.
 */
export class CliCredentials {
	private secret: Promise<string | undefined> | undefined;

	constructor(private readonly load: () => Promise<string | undefined>) {}

	/** The `Authorization` value, or undefined when there is no credential to present. */
	async header(): Promise<string | undefined> {
		this.secret ??= this.load().catch(() => undefined);
		const secret = await this.secret;
		return secret === undefined ? undefined : `${CLI_AUTH_SCHEME} ${secret}`;
	}
}

/** The CLI credential of the server that runs under this user's `MDXSERVE_HOME`. */
export function localCliCredentials(): CliCredentials {
	return new CliCredentials(async () => {
		const read = cliCredentialFile(mdxserveHome(), { warn: () => {} }).read();
		return read.kind === "ok" ? read.secret : undefined;
	});
}
