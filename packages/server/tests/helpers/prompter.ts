import type { Prompter } from "../../src/cli/prompt.js";

/**
 * A `Prompter` that records what it was asked. `confirm` answers from
 * `confirms` in turn (yes once they run out); `checklist` keeps the items
 * `checklist` filters to, every item without one, or cancels; `select` picks
 * what `select` returns for the values offered, the default without one, or
 * cancels.
 */
export function scriptedPrompter(
	options: {
		confirms?: boolean[];
		checklist?: ((offered: string[]) => string[]) | "cancel";
		select?: ((offered: string[]) => string) | "cancel";
	} = {},
): Prompter & {
	asked: string[];
	shown: { message: string; labels: string[] }[];
	selections: { message: string; values: string[]; defaultValue: string }[];
} {
	const asked: string[] = [];
	const shown: { message: string; labels: string[] }[] = [];
	const selections: { message: string; values: string[]; defaultValue: string }[] = [];
	return {
		asked,
		shown,
		selections,
		async select(message, items, defaultValue) {
			const values = items.map((item) => item.value);
			selections.push({ message, values, defaultValue });
			if (options.select === "cancel") return { kind: "cancelled" };
			return { kind: "chosen", value: options.select ? options.select(values) : defaultValue };
		},
		async confirm(question) {
			asked.push(question);
			return options.confirms?.[asked.length - 1] ?? true;
		},
		async checklist(message, items) {
			shown.push({ message, labels: items.map((item) => item.label) });
			if (options.checklist === "cancel") return { kind: "cancelled" };
			const offered = items.map((item) => item.value);
			return { kind: "chosen", values: options.checklist ? options.checklist(offered) : offered };
		},
	};
}
