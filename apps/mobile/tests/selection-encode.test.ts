import { describe, expect, it } from "@jest/globals";
import { encodeRuns, type NativeTextRun } from "../modules/selectable-text";

function run(text: string, look: Partial<NativeTextRun> = {}, source = 0): NativeTextRun {
	return {
		text,
		fontFamily: "JetBrains Mono",
		fontWeight: 400,
		fontSize: 12,
		italic: false,
		color: 0xff000000,
		backgroundColor: null,
		rounded: false,
		strikethrough: false,
		underline: false,
		pressable: false,
		letterSpacing: 0,
		source,
		...look,
	};
}

/** What Swift reads (ios/SelectableTextModule.swift `TextContent`), turned back into runs. */
function decode(json: string): Omit<NativeTextRun, "source">[] {
	const content = JSON.parse(json) as {
		styles: Omit<NativeTextRun, "text" | "source">[];
		runs: [string, number][];
	};
	return content.runs.map(([text, style]) => {
		expect(content.styles[style]).toBeDefined();
		return { text, ...content.styles[style] };
	});
}

describe("encodeRuns", () => {
	it("gives back every run's text and look, in order, without the JavaScript-only source", () => {
		const runs = [
			run("const", { color: 0xff8a3fa8, fontWeight: 500 }, 0),
			run(" x = ", {}, 1),
			run(
				'"y"',
				{ italic: true, underline: true, backgroundColor: 0x40ffcc00, pressable: true },
				2,
			),
			run("\n\t", {}, 3),
		];
		expect(decode(encodeRuns(runs))).toEqual(runs.map(({ source: _, ...rest }) => rest));
	});

	it("keeps each distinct look once", () => {
		const json = encodeRuns([
			run("a"),
			run("b", { italic: true }),
			run("c"),
			run("d", { italic: true }),
		]);
		const content = JSON.parse(json) as { styles: unknown[]; runs: [string, number][] };
		expect(content.styles).toHaveLength(2);
		expect(content.runs).toEqual([
			["a", 0],
			["b", 1],
			["c", 0],
			["d", 1],
		]);
	});

	it("tells a transparent background (0) from none", () => {
		const json = encodeRuns([run("a", { backgroundColor: 0 }), run("b")]);
		expect((JSON.parse(json) as { styles: unknown[] }).styles).toHaveLength(2);
	});

	it("encodes a highlighted block at the highlighting caps in under 250 KB", () => {
		// 64 KB of text in 6,000 runs of 9 looks.
		const colors = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((color) => 0xff000000 + color * 0x111111);
		const text = "abcdefghij";
		const runs = Array.from({ length: 6000 }, (_, index) =>
			run(text.slice(0, 1 + (index % 10)) + (index % 7 === 0 ? "\n" : ""), {
				color: colors[index % colors.length],
			}),
		);
		const characters = runs.reduce((total, { text: value }) => total + value.length, 0);
		expect(characters).toBeGreaterThan(30_000);
		const padded = [...runs, run("x".repeat(64_000 - characters))];
		const json = encodeRuns(padded);
		expect(json.length).toBeLessThan(250_000);
		expect(
			decode(json)
				.map((decoded) => decoded.text)
				.join(""),
		).toBe(padded.map((padding) => padding.text).join(""));
	});
});
