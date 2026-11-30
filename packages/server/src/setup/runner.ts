export { zxCommandRunner } from "../infra/process-runner.js";
interface CommandResult {
	code: number;
	/** Empty for a `terminal` run, whose output went to the terminal. */
	stdout: string;
	stderr: string;
}

export interface CommandRunner {
	which(name: string): Promise<string | undefined>;
	/**
	 * Never throws on a non-zero exit. `terminal` gives the child this process's
	 * stdin, stdout and stderr, so it can prompt the user (stdout and stderr are
	 * then not captured); `captured` pipes and collects its output instead.
	 */
	run(
		command: string,
		args: string[],
		options: { stdio: "terminal" | "captured" },
	): Promise<CommandResult>;
}
