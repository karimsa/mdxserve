import type { CommandRunner } from "../../src/setup/runner.js";

export interface LoggedCall {
	command: string;
	args: string[];
	stdio: "terminal" | "captured";
}

export function fakeRunner(options: {
	available: ReadonlySet<string>;
	exitCodes: (command: string, args: string[]) => number;
	stdout?: (command: string, args: string[]) => string;
}): CommandRunner & { log: LoggedCall[] } {
	const log: LoggedCall[] = [];
	return {
		log,
		async which(name) {
			return options.available.has(name) ? `/usr/bin/${name}` : undefined;
		},
		async run(command, args, runOptions) {
			log.push({ command, args, stdio: runOptions.stdio });
			const code = options.exitCodes(command, args);
			return {
				code,
				stdout: options.stdout?.(command, args) ?? "",
				stderr: code === 0 ? "" : "line1\nboom",
			};
		},
	};
}
