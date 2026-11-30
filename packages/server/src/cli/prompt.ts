import { createInterface } from "node:readline/promises";
import type { Prompter } from "./setup-folders.js";

/** Asks on this process's terminal. Ctrl-C ends the command; Ctrl-D answers no. */
export function terminalPrompter(): Prompter {
	return {
		async confirm(question) {
			const lines = createInterface({ input: process.stdin, output: process.stdout });
			lines.on("SIGINT", () => {
				lines.close();
				process.stdout.write("\n");
				process.exit(130);
			});
			try {
				const answer = (await lines.question(`${question} [Y/n] `)).trim().toLowerCase();
				return answer === "" || answer === "y" || answer === "yes";
			} catch {
				return false;
			} finally {
				lines.close();
			}
		},
	};
}
