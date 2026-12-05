import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
	Alert,
	Linking,
	processColor,
	StyleSheet,
	Text,
	useWindowDimensions,
	View,
} from "react-native";
import { useResolveClassNames } from "uniwind";
import type { AnchorFields } from "@mdxserve/client/comments/anchor";
import type { TreeBlocks } from "@mdxserve/client/comments/tree-blocks";
import type { InlineNode } from "@mdxserve/client/document/tree-types";
import { CommentHighlightsContext } from "@mdxserve/ui/document/comment-highlights";
import { useDocumentEnvironment } from "@mdxserve/ui/document/environment";
import {
	CODE_BACKGROUND,
	CODE_SIZE,
	headingCodeSize,
	CODE_TEXT,
	FOOTNOTE,
	LINK,
	HIGHLIGHT,
	HIGHLIGHT_ACTIVE,
	PROSE,
	STRONG,
	type SelectableBlockProps,
} from "@mdxserve/ui/document/text-runs";
import { SelectableTextView, type NativeTextRun } from "../../modules/selectable-text";
import { useBlockHighlights } from "./block-highlights";
import { anchorFromSelection, blockRuns, blockSelectionText, runActions } from "./block-runs";
import { layoutStyle, nativeRuns, type RunTheme } from "./native-runs";

/** What a document's selectable blocks need from the document: its blocks, and how to start a thread. */
export interface DocumentSelection {
	blocks: TreeBlocks | null;
	/** Opens a new thread on the selected text; null where the reader may not write (a restricted server). */
	startThread: ((anchor: AnchorFields) => void) | null;
	/**
	 * Whether the server stores table cell anchors (`getServerInfo().cellAnchors >= 1`): a table
	 * cell's Comment then anchors on its row and column. Absent is false.
	 */
	cellAnchors?: boolean;
	/**
	 * Told each block's two heights: the `Text` layout's (a code block's computed height) and the
	 * native text's, and a code block's native width. Nothing sets it now: the component gallery's
	 * selection check, which did, became a document in the sample server's Developer checks.
	 */
	onHeights?: (block: object, heights: { layout: number; native: number; width?: number }) => void;
}

export const DocumentSelectionContext = createContext<DocumentSelection | null>(null);

/** The selection menu's item that starts a thread. */
export const COMMENT = "Comment";

/** A colour from the stylesheet as `processColor`'s number, or null. */
export function colorOf(value: unknown): number | null {
	if (typeof value !== "string") return null;
	const processed = processColor(value);
	return typeof processed === "number" ? processed : null;
}

/** A number from the stylesheet, which may give a weight as a string ("600"). */
export function numberOf(value: unknown, fallback: number): number {
	const number = typeof value === "string" ? Number(value) : value;
	return typeof number === "number" && Number.isFinite(number) ? number : fallback;
}

/** The look of every kind of run in a block whose text is drawn in `text`'s classes, or null until the stylesheet answers. */
function useRunTheme(text: string, heading: boolean): RunTheme | null {
	const base = useResolveClassNames(text);
	const prose = useResolveClassNames(PROSE);
	const strong = useResolveClassNames(STRONG);
	const link = useResolveClassNames(LINK);
	const code = useResolveClassNames(`${CODE_TEXT} ${CODE_SIZE}`);
	const codeBackground = useResolveClassNames(CODE_BACKGROUND);
	const footnote = useResolveClassNames(FOOTNOTE);
	const highlight = useResolveClassNames(HIGHLIGHT);
	const highlightActive = useResolveClassNames(HIGHLIGHT_ACTIVE);
	return useMemo(() => {
		const colors = {
			base: colorOf(base.color),
			strong: colorOf(strong.color),
			link: colorOf(link.color),
			code: colorOf(code.color),
			codeBackground: colorOf(codeBackground.backgroundColor),
			highlight: colorOf(highlight.backgroundColor),
			highlightActive: colorOf(highlightActive.backgroundColor),
		};
		const fontSize = base.fontSize;
		const lineHeight = base.lineHeight;
		if (
			Object.values(colors).some((color) => color === null) ||
			typeof fontSize !== "number" ||
			typeof lineHeight !== "number" ||
			typeof base.fontFamily !== "string" ||
			typeof code.fontFamily !== "string"
		)
			return null;
		return {
			base: {
				fontFamily: base.fontFamily,
				fontWeight: numberOf(base.fontWeight, 400),
				fontSize,
				lineHeight,
				color: colors.base as number,
			},
			strong: { fontWeight: numberOf(strong.fontWeight, 600), color: colors.strong as number },
			link: colors.link as number,
			code: {
				fontFamily: code.fontFamily,
				fontWeight: numberOf(code.fontWeight, 500),
				// In a heading the code grows with it, as `InlineCode` does (headingCodeSize).
				fontSize: heading
					? headingCodeSize(
							numberOf(code.fontSize, fontSize),
							fontSize,
							numberOf(prose.fontSize, fontSize),
						)
					: numberOf(code.fontSize, fontSize),
				color: colors.code as number,
				background: colors.codeBackground as number,
			},
			footnoteSize: numberOf(footnote.fontSize, fontSize),
			highlight: colors.highlight as number,
			highlightActive: colors.highlightActive as number,
		};
	}, [
		heading,
		prose,
		base,
		strong,
		link,
		code,
		codeBackground,
		footnote,
		highlight,
		highlightActive,
	]);
}

/**
 * A block of the document as native selectable text (the development build's selectable-text
 * module): the reader selects any part of it, and the selection menu has the system's Copy and,
 * where the reader may write, Comment, which opens a new thread on the selected words. Links and
 * highlights open on a tap, as in `Text`.
 *
 * Its height comes from the same runs laid out, invisible, by a `Text` underneath, so the list
 * row has its size in the same pass as every other row and never jumps; the native view, which
 * lays the runs out with React Native's own text settings, covers it. Should the native text need
 * more room, the block grows to the height it reports. A block runs cannot draw (an image, a
 * builtin) or that is not one of the web's blocks is `fallback`, the `Text` it always was.
 */
function SelectableBlock({ block, look, fallback }: SelectableBlockProps) {
	const selection = useContext(DocumentSelectionContext);
	const highlights = useContext(CommentHighlightsContext);
	const { openLink } = useDocumentEnvironment();
	const { fontScale } = useWindowDimensions();
	const theme = useRunTheme(look.text, look.heading !== undefined);
	const [twin, setTwin] = useState({ width: 0, height: 0 });
	// The native text's height, with the block's width when it was reported. The report comes
	// after the layout, so when the block's width changes the last one is for the old width: it
	// is ignored until the next arrives, or a block that just got wider (and shorter) would grow
	// back to its old height and shrink again, moving every row under it twice.
	const [native, setNative] = useState({ width: 0, height: 0 });
	const twinWidth = useRef(0);
	const twinHeight = twin.height;
	const nativeHeight = native.width === twin.width ? native.height : 0;
	// The runs the native view said it could not read: the block is drawn with `Text` instead.
	const [unreadable, setUnreadable] = useState<readonly NativeTextRun[] | null>(null);

	const blocks = selection?.blocks ?? null;
	const position = blocks?.positionOf(block);
	const treeBlock = position === undefined ? undefined : blocks?.blocks[position];
	const blockMarks = useBlockHighlights(highlights, treeBlock?.sources);
	const text = useMemo(() => {
		if (!treeBlock || !Array.isArray(block)) return null;
		return blockRuns(block as InlineNode[], treeBlock, {
			highlightsOf: (source) => blockMarks.highlights.get(source),
			activeThread: blockMarks.active,
		});
	}, [block, treeBlock, blockMarks]);
	const runs = useMemo(() => (text && theme ? nativeRuns(text, theme) : null), [text, theme]);
	// An action reports the native run drawn from its run.
	const actions = useMemo(
		() =>
			text && runs
				? runActions(text).map((action) => ({
						...action,
						index: runs.findIndex((run) => run.source === action.index),
					}))
				: [],
		[text, runs],
	);
	const onHeights = selection?.onHeights;
	useEffect(() => {
		onHeights?.(block, { layout: twinHeight, native: nativeHeight });
	}, [onHeights, block, twinHeight, nativeHeight]);

	if (
		!SelectableTextView ||
		!blocks ||
		position === undefined ||
		!text ||
		!runs ||
		!theme ||
		unreadable === runs
	)
		return fallback;
	const NativeText = SelectableTextView;
	const startThread = selection?.startThread ?? null;

	return (
		<View
			className={look.spacing}
			nativeID={look.nativeID}
			style={nativeHeight > twinHeight + 1 ? { minHeight: nativeHeight } : undefined}
			testID="selectable-block"
		>
			<Text
				aria-hidden={true}
				className={look.text}
				style={{ opacity: 0 }}
				onLayout={(event) => {
					const { width, height } = event.nativeEvent.layout;
					twinWidth.current = width;
					setTwin((last) =>
						last.width === width && last.height === height ? last : { width, height },
					);
				}}
			>
				{runs.map((run, index) => (
					<Text key={index} style={layoutStyle(run)}>
						{run.text}
					</Text>
				))}
			</Text>
			<NativeText
				style={StyleSheet.absoluteFill}
				runs={runs}
				lineHeight={theme.base.lineHeight}
				fontScale={fontScale}
				commentTitle={startThread ? COMMENT : undefined}
				actions={actions}
				heading={look.heading !== undefined}
				onTextSize={(event) =>
					setNative({ width: twinWidth.current, height: event.nativeEvent.height })
				}
				onRunsError={() => setUnreadable(runs)}
				onPressRun={(event) => {
					const source = runs[event.nativeEvent.index]?.source;
					const press = source === undefined ? null : text.runs[source]?.press;
					if (!press) return;
					if (press.kind === "highlight") highlights?.pressHighlight(press.threadIds);
					else if (press.href === "") return;
					else if (openLink) openLink(press.href);
					else void Linking.openURL(press.href);
				}}
				onComment={(event) => {
					if (!startThread) return;
					const result = anchorFromSelection(
						blockSelectionText(text),
						blocks.descriptions,
						position,
						event.nativeEvent,
					);
					if (result.kind === "ok") startThread(result.anchor);
					else Alert.alert(result.message);
				}}
			/>
		</View>
	);
}

/** The selectable block, where the native view exists (a development build); null in Expo Go. */
export const selectableBlock = SelectableTextView ? SelectableBlock : null;
