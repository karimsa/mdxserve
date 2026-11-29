import { describe, expect, it } from "vitest";
import { assert, boolean, constantFrom, double, property, string, tuple } from "fast-check";
import { formatValue, unitFactor, type Column, type Value } from "@mdxserve/ui/data-table/model";
import {
	DECIMAL_PLACES,
	formatTableNumbers,
	parseTableNumbers,
	roundNumber,
} from "@mdxserve/ui/data-table/number-display";

/** `formatValue` as it was before the Tables settings, kept here to hold "off" to it. */
function formatBefore(value: Value, column: Column, unit?: string): string {
	if (value === null) return "—";
	if (typeof value !== "number") return value;
	const numberFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 20 });
	if (column.type === "percent")
		return `${new Intl.NumberFormat("en-US", { maximumSignificantDigits: 12 }).format(value * 100)}%`;
	if (column.type === "currency")
		return new Intl.NumberFormat("en-US", { style: "currency", currency: column.currency }).format(
			value,
		);
	if (column.type === "time" || column.type === "bytes") {
		const chosen = unit ?? column.unit;
		return `${new Intl.NumberFormat("en-US", { maximumSignificantDigits: 6 }).format((value * unitFactor(column.type, column.unit)) / unitFactor(column.type, chosen))} ${chosen}`;
	}
	return numberFormat.format(value);
}

const COLUMNS: { column: Column; unit?: string }[] = [
	{ column: { key: "n", label: "N", type: "number" } },
	{ column: { key: "p", label: "P", type: "percent" } },
	{ column: { key: "c", label: "C", type: "currency", currency: "USD" } },
	{ column: { key: "c", label: "C", type: "currency", currency: "JPY" } },
	{ column: { key: "t", label: "T", type: "time", unit: "ms" }, unit: "s" },
	{ column: { key: "t", label: "T", type: "time", unit: "s" }, unit: "h" },
	{ column: { key: "b", label: "B", type: "bytes", unit: "B" }, unit: "KB" },
	{ column: { key: "b", label: "B", type: "bytes", unit: "KB" }, unit: "GB" },
	{ column: { key: "x", label: "X", type: "text" } },
];
const anyColumn = constantFrom(...COLUMNS);
const places = constantFrom(...DECIMAL_PLACES);
const finite = double({ noNaN: true, noDefaultInfinity: true, min: -1e12, max: 1e12 });

/** The number a shown text says, without its grouping, sign or unit. */
const numberIn = (text: string) => Number(text.replace(/[,%]/g, "").replace(/ [A-Za-z]+$/, ""));
/** The number a rounded cell stands for, in the unit it is shown in. */
function shownValue(value: number, { column, unit }: (typeof COLUMNS)[number]): number {
	if (column.type === "percent") return value * 100;
	if (column.type === "time" || column.type === "bytes")
		return (
			(value * unitFactor(column.type, column.unit)) / unitFactor(column.type, unit ?? column.unit)
		);
	return value;
}

describe("Tables rounding", () => {
	it("off is byte-identical to the formatting before the setting, for any value", () => {
		assert(
			property(anyColumn, finite, places, ({ column, unit }, value, chosen) => {
				const before = formatBefore(value, column, unit);
				expect(formatValue(value, column, unit)).toBe(before);
				expect(formatValue(value, column, unit, { round: false, places: chosen })).toBe(before);
			}),
		);
		expect(formatValue(null, COLUMNS[0].column, undefined, { round: true, places: 2 })).toBe("—");
		expect(formatValue("Gamma", COLUMNS[8].column, undefined, { round: true, places: 2 })).toBe(
			"Gamma",
		);
	});

	it("never changes currency or text", () => {
		assert(
			property(
				constantFrom(COLUMNS[2], COLUMNS[3]),
				finite,
				places,
				({ column }, value, chosen) => {
					expect(formatValue(value, column, undefined, { round: true, places: chosen })).toBe(
						formatBefore(value, column),
					);
				},
			),
		);
	});

	it("rounds to the chosen places, within half a unit of the last place", () => {
		const rounded = COLUMNS.filter(({ column }) =>
			["number", "percent", "time", "bytes"].includes(column.type),
		);
		assert(
			property(constantFrom(...rounded), finite, places, (entry, value, chosen) => {
				const text = formatValue(value, entry.column, entry.unit, { round: true, places: chosen });
				const digits =
					text
						.replace(/ [A-Za-z]+$/, "")
						.replace(/[,%]/g, "")
						.split(".")[1] ?? "";
				expect(digits.length).toBeLessThanOrEqual(chosen);
				// Trailing zeros are dropped.
				expect(digits.endsWith("0")).toBe(false);
				const exact = shownValue(value, entry);
				expect(Math.abs(numberIn(text) - exact)).toBeLessThanOrEqual(
					0.5 * 10 ** -chosen + Math.abs(exact) * 1e-12,
				);
			}),
		);
	});

	it("never reverses the order of the true values", () => {
		const rounded = COLUMNS.filter(({ column }) => column.type !== "text");
		assert(
			property(constantFrom(...rounded), finite, finite, places, (entry, first, second, chosen) => {
				const [low, high] = first <= second ? [first, second] : [second, first];
				const show = (value: number) =>
					numberIn(
						formatValue(value, entry.column, entry.unit, { round: true, places: chosen }).replace(
							/[$¥]/g,
							"",
						),
					);
				expect(show(low)).toBeLessThanOrEqual(show(high));
			}),
		);
	});

	it("shows a value that rounds to zero as 0, never -0", () => {
		assert(
			property(finite, places, (value, chosen) => {
				const text = roundNumber(value, chosen);
				if (!/[1-9]/.test(text)) expect(text).toBe("0");
			}),
		);
		expect(roundNumber(-0.001, 2)).toBe("0");
		expect(formatValue(-0.001, COLUMNS[0].column, undefined, { round: true, places: 2 })).toBe("0");
		expect(formatValue(-0.00001, COLUMNS[1].column, undefined, { round: true, places: 2 })).toBe(
			"0%",
		);
	});

	it("keeps integers and short decimals as they are", () => {
		const number = COLUMNS[0].column;
		const on = { round: true, places: 2 };
		expect(formatValue(3.14159, number, undefined, on)).toBe("3.14");
		expect(formatValue(1234.5678, number, undefined, on)).toBe("1,234.57");
		expect(formatValue(42, number, undefined, on)).toBe("42");
		expect(formatValue(1.5, number, undefined, on)).toBe("1.5");
		expect(formatValue(2.999, number, undefined, on)).toBe("3");
		expect(formatValue(0.123456, COLUMNS[1].column, undefined, on)).toBe("12.35%");
		expect(formatValue(1234, COLUMNS[4].column, "s", on)).toBe("1.23 s");
		expect(formatValue(1500, COLUMNS[6].column, "KB", on)).toBe("1.46 KB");
		expect(formatValue(3.14159, number, undefined, { round: true, places: 0 })).toBe("3");
		expect(formatValue(1234.5, COLUMNS[2].column, undefined, on)).toBe("$1,234.50");
	});
});

describe("Stored settings", () => {
	it("round trip, and anything else reads as no choice", () => {
		assert(
			property(tuple(boolean(), places), ([round, chosen]) => {
				const value = { round, places: chosen };
				expect(parseTableNumbers(formatTableNumbers(value))).toEqual(value);
			}),
		);
		for (const stored of [
			"",
			"{}",
			"null",
			"2",
			'{"round":true,"places":7}',
			'{"round":1,"places":2}',
			'{"round":true,"places":1.5}',
		])
			expect(parseTableNumbers(stored)).toBeUndefined();
		assert(
			property(string(), (stored) => {
				const parsed = parseTableNumbers(stored);
				if (parsed) expect(DECIMAL_PLACES).toContain(parsed.places);
			}),
		);
	});
});
