import checkbox from "@inquirer/checkbox";
import confirm from "@inquirer/confirm";
import select from "@inquirer/select";

type ChecklistResult = { kind: "chosen"; values: string[] } | { kind: "cancelled" };
type SelectResult = { kind: "chosen"; value: string } | { kind: "cancelled" };

/** How setup asks the user; tests pass a scripted one. */
export interface Prompter {
	/** A yes/no question whose default is yes; cancelling answers no. */
	confirm(question: string): Promise<boolean>;
	/** Asks the user to pick from `items`, all picked to begin with. */
	checklist(
		message: string,
		items: readonly { value: string; label: string }[],
	): Promise<ChecklistResult>;
	/** Asks the user to pick one of `items`, starting on `defaultValue`. */
	select(
		message: string,
		items: readonly { value: string; label: string }[],
		defaultValue: string,
	): Promise<SelectResult>;
}

/** Inquirer's errors for Ctrl-C (`ExitPromptError`) and an aborted prompt (`AbortPromptError`). */
const CANCEL_ERRORS = new Set(["ExitPromptError", "AbortPromptError"]);

function isCancel(error: unknown): boolean {
	return error instanceof Error && CANCEL_ERRORS.has(error.name);
}

/** Runs an inquirer prompt that Esc aborts as well as Ctrl-C. */
async function withEscape<Result>(ask: (signal: AbortSignal) => Promise<Result>): Promise<Result> {
	const controller = new AbortController();
	const onKeypress = (_text: string, key: { name?: string } | undefined) => {
		if (key?.name === "escape") controller.abort();
	};
	process.stdin.on("keypress", onKeypress);
	try {
		return await ask(controller.signal);
	} finally {
		process.stdin.off("keypress", onKeypress);
	}
}

/**
 * Asks on this process's terminal with inquirer. A checklist starts with every
 * item checked: space toggles, Enter confirms. A selection moves with the arrow
 * keys and Enter picks. Ctrl-C or Esc cancels.
 */
export function terminalPrompter(): Prompter {
	return {
		async confirm(question) {
			try {
				return await withEscape((signal) =>
					confirm({ message: question, default: true }, { signal }),
				);
			} catch (error) {
				if (isCancel(error)) return false;
				throw error;
			}
		},
		async checklist(message, items) {
			try {
				const values = await withEscape((signal) =>
					checkbox(
						{
							message,
							choices: items.map((item) => ({
								value: item.value,
								name: item.label,
								checked: true,
							})),
						},
						{ signal },
					),
				);
				return { kind: "chosen", values };
			} catch (error) {
				if (isCancel(error)) return { kind: "cancelled" };
				throw error;
			}
		},
		async select(message, items, defaultValue) {
			try {
				const value = await withEscape((signal) =>
					select(
						{
							message,
							choices: items.map((item) => ({ value: item.value, name: item.label })),
							default: defaultValue,
						},
						{ signal },
					),
				);
				return { kind: "chosen", value };
			} catch (error) {
				if (isCancel(error)) return { kind: "cancelled" };
				throw error;
			}
		},
	};
}
