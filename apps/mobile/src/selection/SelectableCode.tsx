import { useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { Alert, Platform, ScrollView, useWindowDimensions, View } from "react-native";
import { useResolveClassNames } from "uniwind";
import type { CodeRun } from "@mdxserve/client/document/code-runs";
import type { CodeNode } from "@mdxserve/client/document/tree-types";
import { CommentHighlightsContext } from "@mdxserve/ui/document/comment-highlights";
import { HIGHLIGHT, HIGHLIGHT_ACTIVE } from "@mdxserve/ui/document/text-runs";
import { SelectableTextView, type NativeTextRun } from "../../modules/selectable-text";
import { useBlockHighlights } from "./block-highlights";
import { anchorFromSelection, runActions } from "./block-runs";
import { CODE_COLOR_CLASSES } from "../document/code-colors";
import { codeSelectionText, selectionCodeRuns } from "./code-runs";
import { nativeCodeRuns, type CodeTheme } from "./native-runs";
import { colorOf, COMMENT, DocumentSelectionContext, numberOf } from "./SelectableBlock";

/**
 * The classes `CodeText` (src/document/CodeFrame.tsx) draws a code block's source in, without
 * its padding. tests/selection-code.test.tsx holds the two equal.
 */
const CODE_BLOCK_TEXT = "font-mono text-[length:var(--size-xs)] leading-5 text-code-fg";

/** `CodeText`'s padding (`p-4`), each side. */
const CODE_PADDING = 16;

/** A bold token's class, as `codeRunClass` (src/document/code-colors.ts) draws it in `Text`. */
const BOLD = "font-medium";

/**
 * A code block longer than this, in UTF-16 units, stays `Text` (a long press copies all of it):
 * the native view lays the whole block out at once. Set from the device check (C7).
 *
 * @internal Exported for its tests.
 */
export const CODE_SELECTABLE_UNITS = 100_000;

function useSyntaxColor(className: string | null): number | null {
	const resolved = useResolveClassNames(className ?? "");
	return className === null ? null : colorOf(resolved.color);
}

/** The look of a code block's runs, or null until the stylesheet answers. */
function useCodeTheme(): CodeTheme | null {
	const base = useResolveClassNames(CODE_BLOCK_TEXT);
	const bold = useResolveClassNames(BOLD);
	const highlight = useResolveClassNames(HIGHLIGHT);
	const highlightActive = useResolveClassNames(HIGHLIGHT_ACTIVE);
	// One hook per colour, the classes `Text` draws the same tokens with, so the number of hooks
	// never changes. `plain` is the block's own colour.
	const comment = useSyntaxColor(CODE_COLOR_CLASSES.comment);
	const punct = useSyntaxColor(CODE_COLOR_CLASSES.punct);
	const keyword = useSyntaxColor(CODE_COLOR_CLASSES.keyword);
	const string = useSyntaxColor(CODE_COLOR_CLASSES.string);
	const number = useSyntaxColor(CODE_COLOR_CLASSES.number);
	const call = useSyntaxColor(CODE_COLOR_CLASSES.function);
	const tag = useSyntaxColor(CODE_COLOR_CLASSES.tag);
	const attr = useSyntaxColor(CODE_COLOR_CLASSES.attr);
	return useMemo(() => {
		const color = colorOf(base.color);
		const highlightColor = colorOf(highlight.backgroundColor);
		const markActiveColor = colorOf(highlightActive.backgroundColor);
		if (
			color === null ||
			highlightColor === null ||
			markActiveColor === null ||
			typeof base.fontFamily !== "string" ||
			typeof base.fontSize !== "number" ||
			typeof base.lineHeight !== "number"
		)
			return null;
		const palette: Partial<Record<string, number>> = {};
		const named = { comment, punct, keyword, string, number, function: call, tag, attr };
		for (const [name, value] of Object.entries(named)) if (value !== null) palette[name] = value;
		const fontWeight = numberOf(base.fontWeight, 400);
		return {
			fontFamily: base.fontFamily,
			fontWeight,
			boldWeight: numberOf(bold.fontWeight, fontWeight),
			fontSize: base.fontSize,
			lineHeight: base.lineHeight,
			color,
			palette,
			highlight: highlightColor,
			highlightActive: markActiveColor,
		};
	}, [
		base,
		bold,
		highlight,
		highlightActive,
		comment,
		punct,
		keyword,
		string,
		number,
		call,
		tag,
		attr,
	]);
}

interface SelectableCodeProps {
	/** The code node: the block's key in the tree's blocks, and the source of its highlights. */
	node: CodeNode;
	value: string;
	/** `codeRuns(node)`, or null to draw it plain. Must be the same array between renders. */
	tokens: readonly CodeRun[] | null;
	/** The source drawn with `Text`, for where the native view cannot draw it. */
	fallback: ReactNode;
}

/**
 * A code block's source as native selectable text (the development build's selectable-text
 * module), scrolled sideways like `CodeText`: the reader selects any part of it, and the menu
 * has Copy, which copies exactly the selected characters as plain text, and, on a block the web
 * can anchor to where the reader may write, Comment. A Mermaid block's source is not one of the
 * web's blocks, so it has Copy only.
 *
 * Code never wraps and has a fixed line height, so its height is known before it is drawn
 * (lines × line height × the reader's text size) and the list row never moves. Its width comes
 * from the native view, which reports the longest line's. Android scales text non-linearly at a
 * raised text size (large sizes less), which no JavaScript API gives, so there the computed height
 * is a first guess and the native view's own height replaces it once reported.
 */
function SelectableCode({ node, value, tokens, fallback }: SelectableCodeProps) {
	const selection = useContext(DocumentSelectionContext);
	const highlights = useContext(CommentHighlightsContext);
	const { fontScale } = useWindowDimensions();
	const theme = useCodeTheme();
	const [viewport, setViewport] = useState(0);
	// Kept with the node it was measured for, so a recycled list row never takes another block's size.
	const [measured, setMeasured] = useState<{ node: object; width: number; height: number } | null>(
		null,
	);
	const [unreadable, setUnreadable] = useState<readonly NativeTextRun[] | null>(null);

	const blocks = selection?.blocks ?? null;
	const position = blocks?.positionOf(node);
	const sources = useMemo(() => [node], [node]);
	const blockMarks = useBlockHighlights(highlights, sources);
	const drawable = value !== "" && value.length <= CODE_SELECTABLE_UNITS;
	const codeRuns = useMemo(
		() =>
			drawable
				? selectionCodeRuns(value, tokens, blockMarks.highlights.get(node) ?? [], blockMarks.active)
				: [],
		[drawable, value, tokens, node, blockMarks],
	);
	const runs = useMemo(() => (theme ? nativeCodeRuns(codeRuns, theme) : null), [codeRuns, theme]);
	// One native run per code run, so an action's index is the native run's.
	const actions = useMemo(() => runActions({ runs: codeRuns }), [codeRuns]);
	const size = measured?.node === node ? measured : null;
	const computed = theme ? value.split("\n").length * theme.lineHeight * fontScale : 0;
	const onHeights = selection?.onHeights;
	useEffect(() => {
		onHeights?.(node, { layout: computed, native: size?.height ?? 0, width: size?.width ?? 0 });
	}, [onHeights, node, computed, size]);

	if (!SelectableTextView || !drawable || !runs || !theme || unreadable === runs) return fallback;
	const NativeText = SelectableTextView;
	const startThread = selection?.startThread ?? null;
	const commentable = blocks !== null && position !== undefined && startThread !== null;

	return (
		<ScrollView
			horizontal={true}
			showsHorizontalScrollIndicator={false}
			// Android scrolls a focused child into view, and a selection focuses the text view: the
			// block would move by its padding when a selection starts.
			scrollsChildToFocus={Platform.OS === "android" ? false : undefined}
			onLayout={(event) => setViewport(event.nativeEvent.layout.width)}
		>
			{/* The padding is inside the scrolled content, so a selection handle above the first line is not clipped by the frame. */}
			<View style={{ padding: CODE_PADDING }} testID="selectable-code">
				<NativeText
					style={{
						height:
							Platform.OS === "android" && size
								? size.height
								: Math.max(computed, size?.height ?? 0),
						width: Math.max(viewport - CODE_PADDING * 2, size?.width ?? 0),
					}}
					runs={runs}
					lineHeight={theme.lineHeight}
					fontScale={fontScale}
					commentTitle={commentable ? COMMENT : undefined}
					actions={actions}
					heading={false}
					wraps={false}
					copiesPlainText={true}
					onTextSize={(event) =>
						setMeasured({
							node,
							width: event.nativeEvent.width,
							height: event.nativeEvent.height,
						})
					}
					onRunsError={() => setUnreadable(runs)}
					onPressRun={(event) => {
						const press = codeRuns[event.nativeEvent.index]?.press;
						if (press) highlights?.pressHighlight(press.threadIds);
					}}
					onComment={(event) => {
						if (!blocks || position === undefined || !startThread) return;
						const result = anchorFromSelection(
							codeSelectionText(value),
							blocks.descriptions,
							position,
							event.nativeEvent,
						);
						if (result.kind === "ok") startThread(result.anchor);
						else Alert.alert(result.message);
					}}
				/>
			</View>
		</ScrollView>
	);
}

/** The selectable code block, where the native view exists (a development build); null in Expo Go. */
export const selectableCode = SelectableTextView ? SelectableCode : null;
