import { createContext, use, type ReactNode } from "react";
import {
	DEFAULT_TABLE_NUMBERS,
	formatTableNumbers,
	parseTableNumbers,
	TABLE_NUMBERS_STORAGE_KEY,
	TableNumbersContext,
	type TableNumbers,
} from "@mdxserve/ui/data-table/number-display";
import type { KeyValueStorage } from "../servers/storage";
import { useStoredChoice, type StoredChoice } from "./stored-choice";

const TableNumbersChoiceContext = createContext<StoredChoice<TableNumbers> | null>(null);

/** Settings > Tables' choice, how saving it went, and how to change it. */
export function useTableNumbers(): StoredChoice<TableNumbers> {
	const choice = use(TableNumbersChoiceContext);
	if (choice === null) throw new Error("useTableNumbers needs a TableNumbersProvider");
	return choice;
}

/**
 * How numbers in tables are rounded, kept on the device under the key the web client keeps it
 * under in the browser (see `useStoredChoice` for how saving works). Every table under it reads
 * the choice from `TableNumbersContext`, so a change reaches the tables on screen at once.
 */
export function TableNumbersProvider({
	storage,
	children,
}: {
	storage: KeyValueStorage;
	children: ReactNode;
}) {
	const choice = useStoredChoice({
		storage,
		key: TABLE_NUMBERS_STORAGE_KEY,
		fallback: DEFAULT_TABLE_NUMBERS,
		parse: parseTableNumbers,
		format: formatTableNumbers,
		describe: "the table setting",
	});
	return (
		<TableNumbersChoiceContext value={choice}>
			<TableNumbersContext value={choice.value}>{children}</TableNumbersContext>
		</TableNumbersChoiceContext>
	);
}
