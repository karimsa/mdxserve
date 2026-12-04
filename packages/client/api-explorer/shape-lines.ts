import { codeItems } from "./codegen/index";
import { exampleItems } from "./example";
import { diffItems, oneSidedLines, renderItems, type DiffLine, type Item } from "./lines";
import type { ApiModel, Difference, DifferenceAt, Shape } from "./model";
import type { CodeLanguage, SpecSide } from "./settings";

/** One spec's side of a shape: the shape, and the named shapes it may use. */
export interface ShapeSide {
	shape: Shape;
	shapes: ApiModel["shapes"];
}

export interface ShapeLinesInput {
	/** Null when the before spec has no such shape (or there is no before spec). */
	before: ShapeSide | null;
	/** Null when the spec has no such shape (a removed operation or part). */
	after: ShapeSide | null;
	at: DifferenceAt;
	differences: readonly Difference[];
	view: "example" | "code";
	language: CodeLanguage;
	/** Previous, Diff or Current; only a shape both specs have can show anything but its one side. */
	side: SpecSide;
	/**
	 * Whether both specs have the operation. Then a shape only one of them has is a part the
	 * spec added or removed, and its lines are marked so, whatever `side` is.
	 */
	comparing?: boolean;
}

function itemsOf(side: ShapeSide, input: ShapeLinesInput): Item[] {
	return input.view === "example"
		? exampleItems(side.shape, side.shapes, input.at)
		: codeItems(side.shape, side.shapes, input.at, input.language);
}

function plain(lines: readonly string[]): DiffLine[] {
	return lines.map((text) => ({
		mark: "same",
		text,
		details: [],
		breaksExistingClients: false,
		needsNewServer: false,
	}));
}

/** The Example or Code lines of a shape, as the chosen side shows them (S45, S47). */
export function shapeLines(input: ShapeLinesInput): DiffLine[] {
	const { before, after } = input;
	if (before && after && input.side === "diff")
		return diffItems(
			itemsOf(before, input),
			itemsOf(after, input),
			input.differences,
			input.view === "code",
		);
	const one = before && (input.side === "previous" || !after) ? before : after;
	if (!one) return [];
	if (input.comparing && !(before && after))
		return oneSidedLines(
			itemsOf(one, input),
			after ? "added" : "removed",
			input.differences,
			input.view === "code",
		);
	return plain(renderItems(itemsOf(one, input)));
}
