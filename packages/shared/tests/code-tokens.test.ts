import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { designTokenTheme } from "../code-theme";
import {
	CODE_COLORS,
	colorOfForeground,
	decodeStyle,
	encodeStyle,
	FONT_BOLD,
	FONT_ITALIC,
	FONT_UNDERLINE,
} from "../code-tokens";

describe("code tokens", () => {
	it("names a colour for every foreground the code theme uses", () => {
		const foregrounds = [
			designTokenTheme.colors?.["editor.foreground"],
			...(designTokenTheme.settings ?? []).map((setting) => setting.settings.foreground),
		].filter((foreground): foreground is string => foreground !== undefined);
		expect(foregrounds.length).toBeGreaterThan(10);
		for (const foreground of foregrounds) {
			const color = colorOfForeground(foreground);
			expect(foreground === "var(--code-fg)" || color !== "plain", foreground).toBe(true);
		}
		expect(colorOfForeground(undefined)).toBe("plain");
		expect(colorOfForeground("#ff0000")).toBe("plain");
		expect(colorOfForeground("var(--syntax-string)")).toBe("string");
	});

	it("reads back every style it writes", () => {
		fc.assert(
			fc.property(
				fc.constantFrom(...CODE_COLORS),
				fc.integer({ min: 0, max: FONT_ITALIC | FONT_BOLD | FONT_UNDERLINE }),
				(color, fontStyle) => {
					expect(decodeStyle(encodeStyle(color, fontStyle))).toEqual({ color, fontStyle });
				},
			),
		);
	});

	it("refuses a style no server sends", () => {
		expect(decodeStyle(-1)).toBeNull();
		expect(decodeStyle(1.5)).toBeNull();
		expect(decodeStyle(CODE_COLORS.length)).toBeNull();
		expect(decodeStyle(8 << 4)).toBeNull();
	});
});
