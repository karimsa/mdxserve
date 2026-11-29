import { describe, expect, it } from "vitest";
import {
	array,
	assert,
	constant,
	constantFrom,
	double,
	integer,
	oneof,
	property,
} from "fast-check";
import {
	autoUnit,
	byteUnits,
	formatValue,
	timeUnits,
	unitFactor,
	type Column,
	type Value,
} from "@mdxserve/ui/data-table/model";
import { DECIMAL_PLACES, roundsToNonZero } from "@mdxserve/ui/data-table/number-display";
import { deriveTableView } from "@mdxserve/ui/data-table/table-state";

/** A column shown in a unit. */
type UnitColumn = Extract<Column, { type: "time" | "bytes" }>;

const COLUMNS: UnitColumn[] = [
	{ key: "t", label: "Time", type: "time", unit: "ms" },
	{ key: "t", label: "Time", type: "time", unit: "s" },
	{ key: "b", label: "Size", type: "bytes", unit: "B" },
	{ key: "b", label: "Size", type: "bytes", unit: "KB" },
];
const unitsOf = (column: UnitColumn) => (column.type === "time" ? timeUnits : byteUnits);
const factor = (column: UnitColumn, unit: string) => unitFactor(column.type, unit);

/** Values a column may hold: zeros, empties, negatives, tiny and huge magnitudes. */
const value = oneof(
	constant<Value>(null),
	constant<Value>(0),
	integer({ min: -1e12, max: 1e12 }),
	double({ min: -1e6, max: 1e6, noNaN: true }),
	double({ min: 1e-6, max: 1, noNaN: true }),
);
const places = constantFrom(...DECIMAL_PLACES);

/** Whether every non-zero value of the column is non-zero once shown in `unit` at `chosen` places. */
function keepsEveryValue(column: UnitColumn, values: Value[], unit: string, chosen: number) {
	return values.every(
		(cell) =>
			typeof cell !== "number" ||
			cell === 0 ||
			roundsToNonZero(
				(Math.abs(cell) * factor(column, column.unit)) / factor(column, unit),
				chosen,
			),
	);
}

/** The unit chosen before: the largest the biggest magnitude is at least one of. */
function ceilingUnit(column: UnitColumn, values: Value[]): string {
	const magnitude = Math.max(
		0,
		...values.flatMap((cell) =>
			typeof cell === "number" ? [Math.abs(cell) * factor(column, column.unit)] : [],
		),
	);
	const units = unitsOf(column);
	return [...units].reverse().find((unit) => magnitude >= factor(column, unit)) ?? units[0];
}

describe("the automatic display unit", () => {
	it("is the largest unit up to the old choice in which no non-zero value shows as zero", () => {
		assert(
			property(
				constantFrom(...COLUMNS),
				array(value, { maxLength: 12 }),
				places,
				(column, values, chosen) => {
					const units = unitsOf(column);
					const chosenUnit = autoUnit(column, values, chosen);
					const index = units.indexOf(chosenUnit);
					expect(index).toBeGreaterThanOrEqual(0);
					// Never larger than the unit the biggest value is at least one of.
					expect(index).toBeLessThanOrEqual(units.indexOf(ceilingUnit(column, values)));
					if (keepsEveryValue(column, values, units[0], chosen)) {
						expect(keepsEveryValue(column, values, chosenUnit, chosen)).toBe(true);
						// No larger unit up to that ceiling keeps them all.
						for (const larger of units.slice(
							index + 1,
							units.indexOf(ceilingUnit(column, values)) + 1,
						))
							expect(keepsEveryValue(column, values, larger, chosen)).toBe(false);
					} else expect(chosenUnit).toBe(units[0]);
				},
			),
		);
	});

	it("does not depend on row order or on filtering", () => {
		assert(
			property(
				constantFrom(...COLUMNS),
				array(value, { minLength: 1, maxLength: 12 }),
				places,
				(column, values, chosen) => {
					const data = values.map((cell) => ({ [column.key]: cell }));
					const reversed = [...data].reverse();
					const expected = autoUnit(column, values, chosen);
					expect(autoUnit(column, [...values].reverse(), chosen)).toBe(expected);
					const unfiltered = deriveTableView([column], data, { filters: {}, units: {} }, chosen);
					expect(unfiltered.units[column.key]).toBe(expected);
					expect(
						deriveTableView([column], reversed, { filters: {}, units: {} }, chosen).units[
							column.key
						],
					).toBe(expected);
					// A filter that hides every row leaves the unit as it was.
					const filtered = deriveTableView(
						[column],
						data,
						{ filters: { [column.key]: { min: "1e15", unit: column.unit } }, units: {} },
						chosen,
					);
					expect(filtered.rows.length).toBeLessThanOrEqual(data.length);
					expect(filtered.units[column.key]).toBe(expected);
				},
			),
		);
	});

	it("never overrides a unit the reader picked", () => {
		assert(
			property(
				constantFrom(...COLUMNS),
				array(value, { maxLength: 8 }),
				places,
				(column, values, chosen) => {
					const data = values.map((cell) => ({ [column.key]: cell }));
					for (const picked of unitsOf(column))
						expect(
							deriveTableView(
								[column],
								data,
								{ filters: {}, units: { [column.key]: picked } },
								chosen,
							).units[column.key],
						).toBe(picked);
				},
			),
		);
	});
});

describe("examples", () => {
	const time = COLUMNS[0];
	const size = COLUMNS[2];

	it("shows the gallery's table in seconds and KB, so nothing reads 0", () => {
		// Before: m (0.02 m, 0 m, 1.5 m) and MB (0 MB, 0 MB, 1.5 MB).
		expect(autoUnit(time, [1500, 250, 90000], 2)).toBe("s");
		expect(autoUnit(size, [2048, 512, 1572864], 2)).toBe("KB");
		expect(
			[2048, 512, 1572864].map((cell) => formatValue(cell, size, "KB", { round: true, places: 2 })),
		).toEqual(["2 KB", "0.5 KB", "1,536 KB"]);
	});

	it("keeps today's unit when it already shows every value", () => {
		expect(autoUnit(time, [20, 2400, null])).toBe("s");
		expect(autoUnit(size, [5 * 1024 ** 3, 3 * 1024 ** 3])).toBe("GB");
		expect(autoUnit(time, [500])).toBe("ms");
	});

	it("falls to bytes for a column spanning 1 byte to 5 GB", () => {
		expect(autoUnit(size, [1, 5 * 1024 ** 3])).toBe("B");
		expect(formatValue(5 * 1024 ** 3, size, "B", { round: true, places: 2 })).toBe(
			"5,368,709,120 B",
		);
	});

	it("ignores zeros, empty cells and signs", () => {
		expect(autoUnit(size, [0, null, 1572864, -2048])).toBe("KB");
		expect(autoUnit(size, [0, null])).toBe("B");
	});

	it("follows the decimal places, with 2 when rounding is off", () => {
		expect(autoUnit(time, [250, 90000], 0)).toBe("ms");
		expect(autoUnit(time, [250, 90000], 2)).toBe("s");
		expect(autoUnit(time, [250, 90000])).toBe("s");
		// Even milliseconds cannot show 0.001 ms at 2 places: the smallest unit it is.
		expect(autoUnit(time, [0.001, 90000], 2)).toBe("ms");
	});
});
