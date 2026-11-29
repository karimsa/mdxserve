import { renderUnicodeCompact } from "uqr";

/** What the terminal can show; undefined when stdout is not a terminal. */
export interface TerminalSize {
	columns: number;
	rows: number;
}

/**
 * A QR code of `text` as terminal lines, two modules to a line, with a 2-module border.
 * Light modules are blocks and dark ones blanks, which reads right on a dark terminal; with
 * `color`, white on black makes it read right on a light one too.
 */
export function drawQr(text: string, color: boolean): string[] {
	const lines = renderUnicodeCompact(text, { ecc: "M", border: 2 })
		.split("\n")
		.filter((line) => line.length > 0);
	return color ? lines.map((line) => `\u001B[97;40m${line}\u001B[0m`) : lines;
}

/** The columns and lines a code of `text` takes. */
export function qrSize(text: string): { columns: number; lines: number } {
	const lines = drawQr(text, false);
	return { columns: Math.max(...lines.map((line) => [...line].length)), lines: lines.length };
}
