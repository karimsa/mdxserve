import { colorOfForeground, encodeStyle, FONT_UNDERLINE } from "@mdxserve/shared/code-tokens";

/** One token of a highlighted line, as Shiki gives it. */
export interface ThemedPiece {
	content: string;
	color?: string;
	fontStyle?: number;
}

/**
 * A highlighted line as a code node's `tokens` carry it: `[length, style, length, style, …]`,
 * lengths adding up to the line's. A run of whitespace takes the style of the run before it (or
 * after it, at the start of a line), since it looks the same in any colour, so it never splits
 * two runs of one style; under an underline it keeps its own. Adjacent runs of one style merge.
 */
export function encodeLine(pieces: readonly ThemedPiece[]): number[] {
	const styled = pieces
		.filter((piece) => piece.content.length > 0)
		.map((piece) => {
			const fontStyle = piece.fontStyle ?? 0;
			const blank = /^\s+$/.test(piece.content) && (fontStyle & FONT_UNDERLINE) === 0;
			return {
				length: piece.content.length,
				style: blank ? null : encodeStyle(colorOfForeground(piece.color), fontStyle),
			};
		});
	const firstStyle = styled.find((piece) => piece.style !== null)?.style ?? encodeStyle("plain", 0);
	const encoded: number[] = [];
	let current = firstStyle;
	for (const piece of styled) {
		if (piece.style !== null) current = piece.style;
		if (encoded.length > 0 && encoded[encoded.length - 1] === current) {
			encoded[encoded.length - 2] += piece.length;
		} else {
			encoded.push(piece.length, current);
		}
	}
	return encoded;
}
