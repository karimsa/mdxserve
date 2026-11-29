import { createContext } from "react";

/**
 * How a reader wants the numbers in tables shown, chosen in Settings > Tables on each device:
 * rounded to `places` decimal places, or (`round` false) with every digit the document has.
 * Sorting, filtering and the cell menu's precise items always use the true values.
 */
export interface TableNumbers {
	round: boolean;
	/** One of `DECIMAL_PLACES`. */
	places: number;
}

/** The places a reader can choose: a small bounded choice, not free text. */
export const DECIMAL_PLACES = [0, 1, 2, 3, 4, 5, 6] as const;

/** Where both clients keep the choice: the browser's localStorage, the app's device storage. */
export const TABLE_NUMBERS_STORAGE_KEY = "mdxserve.tables.numbers";

/** What a client starts with before the reader chooses: rounded to 2 places. */
export const DEFAULT_TABLE_NUMBERS: TableNumbers = { round: true, places: 2 };

/**
 * No rounding: tables exactly as they were before the setting. The context's value when no
 * client provides one (the tests, the gallery's checks).
 */
export const UNROUNDED: TableNumbers = { round: false, places: 2 };

/** The settings every table on screen reads; each client provides the reader's choice. */
export const TableNumbersContext = createContext<TableNumbers>(UNROUNDED);

/** The stored text as settings, or undefined when it is not a valid choice. */
export function parseTableNumbers(stored: string): TableNumbers | undefined {
	try {
		const value: unknown = JSON.parse(stored);
		if (
			value !== null &&
			typeof value === "object" &&
			"round" in value &&
			"places" in value &&
			typeof value.round === "boolean" &&
			DECIMAL_PLACES.some((places) => places === value.places)
		)
			return { round: value.round, places: value.places as number };
	} catch {
		/* not JSON: not a choice */
	}
	return undefined;
}

export function formatTableNumbers(value: TableNumbers): string {
	return JSON.stringify({ round: value.round, places: value.places });
}

/**
 * The places a unit is tested at: the chosen places when rounding, else 2 (the request's own
 * number). The cell menu offers only units a value is something in at these places, and the
 * automatic display unit (`autoUnit`) is one in which no non-zero value of the column is 0.
 */
export function unitTestPlaces(display: TableNumbers): number {
	return display.round ? display.places : 2;
}

const formats = new Map<string, Intl.NumberFormat>();
function formatter(places: number, grouping: boolean): Intl.NumberFormat {
	const key = `${places}:${grouping}`;
	let format = formats.get(key);
	if (!format) {
		format = new Intl.NumberFormat("en-US", {
			maximumFractionDigits: places,
			useGrouping: grouping,
		});
		formats.set(key, format);
	}
	return format;
}

/**
 * `value` rounded to at most `places` decimal places, trailing zeros dropped, grouped as the
 * tables group (`grouping`). A value that rounds to zero is `0`, never `-0`.
 */
export function roundNumber(value: number, places: number, grouping = true): string {
	const format = formatter(places, grouping);
	const text = format.format(value);
	return Number.isFinite(value) && !/[1-9]/.test(text) ? format.format(0) : text;
}

/** Whether `value` is something other than zero once rounded to `places`. */
export function roundsToNonZero(value: number, places: number): boolean {
	return /[1-9]/.test(formatter(places, false).format(value));
}
