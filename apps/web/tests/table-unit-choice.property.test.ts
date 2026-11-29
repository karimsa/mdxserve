import { describe, expect, it } from "vitest";
import { array, assert, constantFrom, integer, oneof, constant, property } from "fast-check";
import {
	autoUnit,
	byteUnits,
	timeUnits,
	type Column,
	type Value,
} from "@mdxserve/ui/data-table/model";
import { DECIMAL_PLACES } from "@mdxserve/ui/data-table/number-display";
import { changeUnit, deriveTableView } from "@mdxserve/ui/data-table/table-state";

/*
 * A unit the reader chooses (the app's header menu or the web's column menu, both through
 * `changeUnit`) is what the column shows, whatever its values and the decimal places; "auto"
 * gives the automatic unit back.
 */

type UnitColumn = Extract<Column, { type: "time" | "bytes" }>;
const COLUMNS: UnitColumn[] = [
	{ key: "t", label: "Time", type: "time", unit: "ms" },
	{ key: "b", label: "Size", type: "bytes", unit: "B" },
];
const value = oneof(constant<Value>(null), constant<Value>(0), integer({ min: -1e12, max: 1e12 }));

describe("a chosen display unit", () => {
	it("is never overridden by the automatic unit, and auto restores it", () => {
		assert(
			property(
				constantFrom(...COLUMNS),
				array(value, { maxLength: 10 }),
				constantFrom(...DECIMAL_PLACES),
				constantFrom(...DECIMAL_PLACES),
				(column, values, chosenAt, shownAt) => {
					const data = values.map((cell) => ({ [column.key]: cell }));
					const empty = { filters: {}, units: {} };
					const shown = deriveTableView([column], data, empty, chosenAt).units[column.key];
					for (const unit of column.type === "time" ? timeUnits : byteUnits) {
						const picked = changeUnit(empty, column, unit, data, shown, chosenAt);
						expect(picked.units[column.key]).toBe(unit);
						// Changing the decimal places afterwards leaves the reader's unit alone.
						expect(deriveTableView([column], data, picked, shownAt).units[column.key]).toBe(unit);
						const automatic = changeUnit(picked, column, "auto", data, unit, shownAt);
						expect(deriveTableView([column], data, automatic, shownAt).units[column.key]).toBe(
							autoUnit(column, values, shownAt),
						);
					}
				},
			),
		);
	});
});
