import { requireNativeView, requireOptionalNativeModule } from "expo";
import { createElement, useMemo, type ComponentType } from "react";
import { Platform, type NativeSyntheticEvent, type ViewProps } from "react-native";

/** One run of a block's text in one style, as the native view draws it (ios/SelectableTextModule.swift). */
export interface NativeTextRun {
	text: string;
	fontFamily: string;
	/** 100 to 900. */
	fontWeight: number;
	/** Points, before `fontScale`. */
	fontSize: number;
	italic: boolean;
	/** `processColor`'s number. */
	color: number;
	backgroundColor: number | null;
	rounded: boolean;
	strikethrough: boolean;
	underline: boolean;
	pressable: boolean;
	/** Space after each character, in points (React Native's `letterSpacing`). */
	letterSpacing: number;
	/** The index of the run of the block's text this is drawn from, which presses report. */
	source: number;
}

export interface SelectableTextProps extends ViewProps {
	runs: readonly NativeTextRun[];
	/** Points, before `fontScale`. */
	lineHeight: number;
	/** The reader's text size, which `Text` applies to its font and line height. */
	fontScale: number;
	/** The selection menu's extra item; absent, the menu has only the system's (Copy…). */
	commentTitle?: string;
	/** The links and highlights as VoiceOver actions: a label, and the run a press reports. */
	actions: readonly { name: string; index: number }[];
	heading: boolean;
	/** False for code: lines break only where the text has a line break, however wide the view. */
	wraps?: boolean;
	/** Copy puts the selected characters on the pasteboard as plain text only, with no fonts or colours. */
	copiesPlainText?: boolean;
	/** How the lines are aligned (a table cell's column); left when absent. */
	textAlign?: "left" | "center" | "right";
	/** Digits of equal width, as `fontVariant: ["tabular-nums"]` gives `Text` (a table cell). */
	tabularNumbers?: boolean;
	/** Select the word at this point, in the view's coordinates, once it has laid out, and show the menu. */
	selectAt?: { x: number; y: number };
	/** The reader chose the extra item: the selection, in UTF-16 units of the runs' joined text. */
	onComment?: (event: NativeSyntheticEvent<{ start: number; end: number; text: string }>) => void;
	/** The reader tapped a pressable run. */
	onPressRun?: (event: NativeSyntheticEvent<{ index: number }>) => void;
	/** The size the text needs at the view's width: with `wraps` false, its longest line's width. */
	onTextSize?: (event: NativeSyntheticEvent<{ width: number; height: number }>) => void;
	/** The view could not read `runs` and draws nothing: the block must be drawn another way. */
	onRunsError?: (event: NativeSyntheticEvent<{ message: string }>) => void;
}

/**
 * The version of the `runs` JSON `encodeRuns` writes. The native module says which version it
 * reads (`runsFormat`); a build that reads another, or says nothing (one made before the format
 * had a version), is treated as absent, so its documents are drawn with `Text` rather than with
 * runs it would fail to decode and draw blank.
 */
const RUNS_FORMAT = 2;

/** How the native view draws a run: every field but its text and `source`. */
type RunLook = Omit<NativeTextRun, "text" | "source">;

/**
 * The runs as the native view reads them: each distinct look once, and each run as its text and
 * the index of its look. A highlighted code block has thousands of runs in a handful of looks.
 *
 * @internal Exported for its tests.
 */
export function encodeRuns(runs: readonly NativeTextRun[]): string {
	const styles: RunLook[] = [];
	const indexes = new Map<string, number>();
	const pairs = runs.map(({ text, source: _, ...look }) => {
		const key = [
			look.fontFamily,
			look.fontWeight,
			look.fontSize,
			look.italic,
			look.color,
			look.backgroundColor,
			look.rounded,
			look.strikethrough,
			look.underline,
			look.pressable,
			look.letterSpacing,
		].join("|");
		let index = indexes.get(key);
		if (index === undefined) {
			index = styles.length;
			indexes.set(key, index);
			styles.push(look);
		}
		return [text, index] as const;
	});
	return JSON.stringify({ styles, runs: pairs });
}

/** What the native view takes: the runs, actions and point as JSON, which Swift decodes with its own types. */
type NativeProps = Omit<SelectableTextProps, "runs" | "actions" | "selectAt"> & {
	runs: string;
	actions: string;
	selectAt?: string;
};

function nativeView(): ComponentType<SelectableTextProps> {
	const Native = requireNativeView<NativeProps>("SelectableText");
	return function SelectableText({ runs, actions, selectAt, ...props }: SelectableTextProps) {
		// Encoded once per change of the runs, not on every render.
		const encoded = useMemo(() => encodeRuns(runs), [runs]);
		const encodedActions = useMemo(() => JSON.stringify(actions), [actions]);
		const x = selectAt?.x;
		const y = selectAt?.y;
		const point = useMemo(
			() => (x === undefined || y === undefined ? undefined : JSON.stringify({ x, y })),
			[x, y],
		);
		return createElement(Native, {
			...props,
			runs: encoded,
			actions: encodedActions,
			...(point === undefined ? {} : { selectAt: point }),
		});
	};
}

const nativeModule =
	Platform.OS === "ios"
		? requireOptionalNativeModule<{ runsFormat?: unknown; tableCells?: unknown }>("SelectableText")
		: null;

/**
 * The `runs` format each side speaks, for the selection check to print: `native` is null where
 * the app has no module (Expo Go, Android, the tests) and undefined for a build from before the
 * format had a version.
 */
export const runsFormats = {
	native: nativeModule ? nativeModule.runsFormat : null,
	script: RUNS_FORMAT,
};

/**
 * The selectable text view, or null where its native code is absent or reads another `runs`
 * format: Expo Go, Android, the tests, and a development build older than this JavaScript. The
 * module is looked up before the view, so an app without it never asks React Native for a view
 * it has not got.
 */
export const SelectableTextView: ComponentType<SelectableTextProps> | null =
	runsFormats.native === RUNS_FORMAT ? nativeView() : null;

/**
 * Whether the view takes a table cell's props (`textAlign`, `tabularNumbers`, `selectAt`): a
 * development build made before them has the view but would draw a cell left-aligned, so its
 * cells stay `Text`.
 */
export const selectableCells = SelectableTextView !== null && nativeModule?.tableCells === true;
