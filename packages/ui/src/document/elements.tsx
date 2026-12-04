import {
	createContext,
	useContext,
	useEffect,
	useRef,
	useSyncExternalStore,
	type ReactNode,
} from "react";
import { Check } from "lucide-react-native/icons";
import {
	Animated,
	Image,
	PixelRatio,
	Platform,
	Pressable,
	ScrollView,
	Text,
	useWindowDimensions,
	View,
} from "react-native";
import { useResolveClassNames } from "uniwind";
import { splitByHighlights, type Highlight } from "@mdxserve/client/comments/highlights";
import { cutCodeRuns, type CodeRun } from "@mdxserve/client/document/code-runs";
import type { ErrorNode } from "@mdxserve/client/document/tree-types";
import { CellAlignContext } from "../data-table/cell-align";
import { ALIGN, TABULAR } from "../data-table/layout";
import Kbd from "../builtins/Kbd";
import { Heading, headingClasses, Link } from "../primitives/Text";
import { SPRINGS } from "../tokens/springs";
import { CommentHighlightsContext, type CommentHighlights } from "./comment-highlights";
import { COMPACT_HEADING, COMPACT_PROSE, CompactTextContext } from "./compact-text";
import { useDocumentEnvironment, type ImageView } from "./environment";
import {
	CODE_BACKGROUND,
	CODE_SIZE,
	CODE_TEXT,
	FOOTNOTE,
	headingCodeSize,
	isChip,
	HIGHLIGHT,
	HIGHLIGHT_ACTIVE,
	PROSE,
	SelectableBlockContext,
	STRONG,
	textOf,
	type BlockLook,
} from "./text-runs";

/*
 * The app's document elements: React Native views and text in the prose's type scale. A block
 * is a `View` (or a `Text` for a paragraph), and everything inline is a `Text` inside it, which
 * React Native lays out as runs of one line. The web's are elements.web.tsx.
 */

interface Children {
	children?: ReactNode;
}

/** The block a text element draws (nodes.tsx passes it), for the comment features that need it. */
interface Block {
	block?: object;
}

/**
 * A block's text: the app's selectable text when the development build has it (Copy and Comment
 * in the selection menu), else `fallback`, the block drawn with `Text`.
 */
function SelectableOr({
	block,
	look,
	fallback,
}: {
	block: object | undefined;
	look: BlockLook;
	fallback: ReactNode;
}) {
	const Selectable = useContext(SelectableBlockContext);
	if (!Selectable || !block) return fallback;
	return <Selectable block={block} look={look} fallback={fallback} />;
}

export function Paragraph({ block, children }: Children & Block) {
	const compact = useContext(CompactTextContext);
	if (compact) return <Text className={`my-1 ${COMPACT_PROSE}`}>{children}</Text>;
	return (
		<SelectableOr
			block={block}
			look={{ text: PROSE, spacing: "my-2" }}
			fallback={<Text className={`my-2 ${PROSE}`}>{children}</Text>}
		/>
	);
}

export function Blockquote({ children }: Children) {
	return <View className="my-2 border-l-2 border-border-strong pl-4">{children}</View>;
}

/** Whether a list is numbered, and its first number, for the items inside it. */
const ListContext = createContext<{ ordered: boolean; start: number } | null>(null);
/** The item's position in its list, for its number. */
const ItemIndexContext = createContext(0);

export function List({
	ordered,
	start,
	children,
}: Children & { ordered: boolean; start: number | null }) {
	const items = Array.isArray(children) ? children : [children];
	return (
		<ListContext value={{ ordered, start: start ?? 1 }}>
			<View role="list" className="my-2 gap-1">
				{items.map((item, index) => (
					<ItemIndexContext key={index} value={index}>
						{item}
					</ItemIndexContext>
				))}
			</View>
		</ListContext>
	);
}

/**
 * A list item: its marker (a bullet, a number, or a task item's checkbox) in a column of its
 * own, beside the item's content, whose blocks (paragraphs, a nested list) stack one under
 * another.
 */
export function ListItem({
	checked,
	box,
	children,
}: Children & { checked: boolean | null; box?: ReactNode }) {
	const list = useContext(ListContext);
	const index = useContext(ItemIndexContext);
	const marker = list?.ordered ? `${list.start + index}.` : "•";
	const prose = useContext(CompactTextContext) ? COMPACT_PROSE : PROSE;
	return (
		<View role="listitem" className={`flex-row ${checked === null ? "gap-2" : "gap-3"}`}>
			{checked === null ? (
				<Text className={`min-w-4 text-right ${prose} text-text-muted`}>{marker}</Text>
			) : (
				(box ?? <TaskBox checked={checked} />)
			)}
			<View className="min-w-0 flex-1">{children}</View>
		</View>
	);
}

/** The prose's line height, in points: a task box is centred on the first line of its item. */
function useProseLineHeight(): number {
	const { lineHeight } = useResolveClassNames(PROSE);
	return typeof lineHeight === "number" ? lineHeight : FALLBACK_LINE_HEIGHT;
}

/** 16.5 pt × 1.72, the `--size-prose` and `--leading-prose` tokens, until the stylesheet answers. */
const FALLBACK_LINE_HEIGHT = 28;
/** The box's side, about the height of the prose's capitals plus their descenders. */
const BOX = 20;
/** Enough room around the box for a 44 pt touch target, without moving anything. */
const HIT_SLOP = { top: 12, bottom: 12, left: 12, right: 12 };

/**
 * A task list item's checkbox, drawn like the web's: a rounded box with a visible border when
 * unchecked, filled with the accent and a white check when checked. It sits in the list's marker
 * column, centred on the item's first line. With `onToggle` the reader can tick it, and the box
 * settles in with the controls' snap spring; without, it shows what the file says. `disabled`
 * (a read-only server, or another tick being saved) dims it and leaves it untouchable. `label` is
 * what VoiceOver reads with its state: the item's text.
 */
export function TaskBox({
	checked,
	onToggle,
	disabled = false,
	label,
}: {
	checked: boolean;
	onToggle?: () => void;
	disabled?: boolean;
	label?: string;
}) {
	const lineHeight = useProseLineHeight();
	const { color: checkColor } = useResolveClassNames("text-n-25");
	const scale = useRef(new Animated.Value(1)).current;
	const shown = useRef(checked);
	useEffect(() => {
		if (shown.current === checked) return;
		shown.current = checked;
		scale.setValue(0.82);
		Animated.spring(scale, { toValue: 1, ...SPRINGS.snap, useNativeDriver: true }).start();
	}, [checked, scale]);
	// The classes go on a plain view: Uniwind styles React Native's own components, and the
	// animated wrapper only scales.
	const box = (
		<Animated.View style={{ transform: [{ scale }] }}>
			<View
				style={{ width: BOX, height: BOX }}
				className={`items-center justify-center rounded-sm ${checked ? "bg-surface-accent" : "border-2 border-text-subtle"} ${disabled ? "opacity-50" : ""}`}
			>
				{checked ? (
					<Check
						size={14}
						strokeWidth={3}
						color={typeof checkColor === "string" ? checkColor : undefined}
						aria-hidden={true}
					/>
				) : null}
			</View>
		</Animated.View>
	);
	const column = { height: lineHeight, width: BOX };
	if (!onToggle) {
		return (
			<View
				accessible={true}
				role="checkbox"
				aria-checked={checked}
				aria-disabled={true}
				accessibilityLabel={label}
				style={column}
				className="justify-center"
			>
				{box}
			</View>
		);
	}
	return (
		<Pressable
			role="checkbox"
			aria-checked={checked}
			aria-disabled={disabled}
			accessibilityLabel={label}
			disabled={disabled}
			onPress={onToggle}
			hitSlop={HIT_SLOP}
			style={column}
			className="justify-center"
		>
			{box}
		</Pressable>
	);
}

/** A tight list item's text: one line of runs. */
export function TightText({ block, children }: Children & Block) {
	const compact = useContext(CompactTextContext);
	if (compact) return <Text className={COMPACT_PROSE}>{children}</Text>;
	return (
		<SelectableOr
			block={block}
			look={{ text: PROSE, spacing: "" }}
			fallback={<Text className={PROSE}>{children}</Text>}
		/>
	);
}

/**
 * A Markdown table cell's content, in the table's type: small, the header muted, aligned as its
 * column is (`CellAlignContext`, from the table) with digits of equal width.
 */
export function CellText({ header, children }: Children & Block & { header: boolean }) {
	const align = useContext(CellAlignContext);
	const type = `font-sans leading-normal ${header ? "text-[length:var(--size-xs)]" : "text-[length:var(--size-sm)]"}`;
	return (
		<Text
			style={TABULAR}
			className={`shrink ${ALIGN[align]} ${type} ${header ? "font-semibold text-text-muted" : "text-text-body"}`}
		>
			<SurroundingTextContext value={{ classes: type, heading: false }}>
				{children}
			</SurroundingTextContext>
		</Text>
	);
}

/** A run of inline nodes among a container's blocks: one line of prose. */
export function InlineRun({ children }: Children) {
	return <Text className={`my-1 ${PROSE}`}>{children}</Text>;
}

export function Rule() {
	return <View className="my-4 h-px bg-border-default" />;
}

export function Emphasis({ children }: Children) {
	return <Text className="italic">{children}</Text>;
}

export function Strong({ children }: Children) {
	return <Text className={STRONG}>{children}</Text>;
}

export function Delete({ children }: Children) {
	return <Text className="line-through">{children}</Text>;
}

/** Inside a link a highlight does not take the press: the link keeps it. */
const InsideLinkContext = createContext(false);

const NO_HIGHLIGHTS: CommentHighlights["subscribe"] = () => () => {};

/**
 * The comment highlights on one tree node and the active thread, redrawn only when they change for
 * this node. `press` is null inside a link, or with no comment highlights around the document.
 */
function useHighlights(source: object | undefined): {
	highlights: readonly Highlight[] | undefined;
	active: string | null;
	press: ((threadIds: readonly string[]) => void) | null;
} {
	const context = useContext(CommentHighlightsContext);
	const insideLink = useContext(InsideLinkContext);
	const subscribe = context?.subscribe ?? NO_HIGHLIGHTS;
	const highlights = useSyncExternalStore(subscribe, () =>
		context && source ? context.highlightsOf(source) : undefined,
	);
	const active = useSyncExternalStore(subscribe, () =>
		context && highlights ? context.activeThread() : null,
	);
	return {
		highlights,
		active,
		press: context && !insideLink ? (threadIds) => context.pressHighlight(threadIds) : null,
	};
}

/** A text node: `renderText`'s output in the app. */
export function renderText(node: { value: string }): ReactNode {
	return <MarkedText source={node} value={node.value} />;
}

/**
 * A node's text with its comment highlights: each highlighted stretch a nested `Text` with the highlight's
 * background, which taps open its thread. With no highlights it is the same string `textOf` gives.
 * The highlights' offsets are in `value`; each piece is collapsed on its own, which gives the same
 * text because a highlight never starts or ends inside a run of whitespace. `code` keeps the value's
 * own whitespace, for inline code and code blocks.
 *
 * `runs` are a highlighted code block's (their texts joined are `value`): each is cut at the highlight
 * edges, and a piece with a class from `runClass` or a highlight is a nested `Text`; the rest are
 * bare strings in the block's own `Text`.
 */
export function MarkedText({
	source,
	value,
	code = false,
	runs,
	runClass,
}: {
	source: object;
	value: string;
	code?: boolean;
	runs?: readonly CodeRun[];
	runClass?: (run: CodeRun) => string | null;
}) {
	const { highlights, active, press } = useHighlights(source);
	if (runs && runClass) {
		return (
			<>
				{cutCodeRuns(runs, highlights ?? []).map((piece) => {
					const highlightClass =
						piece.threadIds.length === 0
							? null
							: piece.threadIds.includes(active ?? "")
								? HIGHLIGHT_ACTIVE
								: HIGHLIGHT;
					const className = [runClass(piece.run), highlightClass].filter(Boolean).join(" ");
					if (className === "") return piece.text;
					return (
						<Text
							key={piece.start}
							className={className}
							onPress={highlightClass && press ? () => press(piece.threadIds) : undefined}
						>
							{piece.text}
						</Text>
					);
				})}
			</>
		);
	}
	const shown = (text: string) => (code ? text : textOf(text));
	if (!highlights || highlights.length === 0) return shown(value);
	return (
		<>
			{splitByHighlights(value.length, highlights).map((piece) => {
				const text = shown(value.slice(piece.start, piece.end));
				if (piece.threadIds.length === 0) return text;
				return (
					<Text
						key={piece.start}
						className={piece.threadIds.includes(active ?? "") ? HIGHLIGHT_ACTIVE : HIGHLIGHT}
						onPress={press ? () => press(piece.threadIds) : undefined}
					>
						{text}
					</Text>
				);
			})}
		</>
	);
}

/**
 * JetBrains Mono's ascender, descender and x-height, as shares of its size (hhea 1020 and −300,
 * OS/2 x-height 550, of 1000 units).
 */
const MONO_ASCENT = 1.02;
const MONO_DESCENT = 0.3;
const MONO_X_HEIGHT = 0.55;
/**
 * Manrope's ascender, descender and x-height, as shares of its size (hhea 2132 and −600, OS/2
 * x-height 1080, of 2000 units).
 */
const SANS_ASCENT = 1.066;
const SANS_DESCENT = 0.3;
const SANS_X_HEIGHT = 0.54;
/**
 * How far below a line's bottom TextKit's default font (Helvetica 12 pt) reaches: React Native
 * gives an inline view's character no font, so TextKit gives it this one.
 */
const DEFAULT_FONT_DESCENT = 2.76;

/**
 * The classes of the text an inline code chip sits in, for its size and line height: the
 * prose's, unless a heading or a table cell says otherwise. Inline code in a heading is sized
 * to it (`headingCodeSize`); anywhere else it keeps `CODE_SIZE`.
 */
const SurroundingTextContext = createContext({ classes: PROSE, heading: false });

/**
 * How far to move a chip down so its code's baseline is the surrounding text's, raised by
 * `chipLift`, in points rounded to the pixel; the sizes are as drawn, with the reader's text size
 * (`fontScale`) applied.
 * React Native on iOS (RCTTextLayoutManager) puts an inline view's bottom at the bottom of its
 * line box plus its character's font's descender, the default font's, as TextKit lays the line
 * out:
 *
 * - The baseline is the surrounding font's descender (rounded to the point) above the line box's
 *   bottom, and the glyphs then move up by `RCTApplyBaselineOffset`'s centring offset when the
 *   line is taller than the font.
 * - The chip is as tall as the code's own line (ascender to descender), rounded up to the pixel
 *   as React Native sizes an inline view, and the code's baseline is its ascender below the top.
 *
 * Android places an inline view more simply, its bottom on the line's baseline.
 */
function chipShift(code: number, size: number, lineHeight: number | undefined, pixel: number) {
	const lift = chipLift(code, size);
	const chip = Math.ceil((code * (MONO_ASCENT + MONO_DESCENT) + 0.01) * pixel) / pixel;
	const baselineAboveBottom = chip - code * MONO_ASCENT;
	if (Platform.OS === "android") {
		// React Native on Android (TextLayoutManager) puts an inline view's bottom on its line's
		// baseline, whatever the line's height.
		return Math.round((baselineAboveBottom - lift) * pixel) / pixel;
	}
	const fontLine = size * (SANS_ASCENT + SANS_DESCENT);
	const line = lineHeight ?? fontLine;
	const centring = line >= fontLine ? (line - fontLine) / 2 : 0;
	const bottomBelowBaseline = Math.round(size * SANS_DESCENT) + centring - DEFAULT_FONT_DESCENT;
	return Math.round((baselineAboveBottom - bottomBelowBaseline - lift) * pixel) / pixel;
}

/**
 * How far a chip's code rises above the text's baseline, in points: half the difference of the
 * two x-heights, so the code's lowercase is centred on the text's. This is optical, not
 * typographic: on a shared baseline the code's shorter lowercase (7.2 pt against prose's 8.9 pt)
 * reads as sitting low. The native selectable text lifts a chip by the same rule (`chipLift` in
 * SelectableTextView.swift).
 */
function chipLift(code: number, size: number): number {
	return Math.max(0, (size * SANS_X_HEIGHT - code * MONO_X_HEIGHT) / 2);
}

/**
 * Inline code, sized to sit with the prose (`--size-sm`, JetBrains Mono) and never changing the
 * line height of the text around it.
 *
 * iOS draws a nested `Text`'s background over the whole line box and cannot pad or round it,
 * so a short code word with no space in it (an identifier, a flag, a short path) is a chip of
 * its own: a view inside the line, as tall as the code's own line, rounded and padded like the
 * web's `<code>`, moved by `chipShift` so its text shares the line's baseline and its box is
 * centred where the web's is. Anything longer, or with a space, must be able to wrap, and a view
 * cannot: it is accent-coloured monospaced text with no background, so a wrapped path never
 * becomes a slab.
 */
export function InlineCode({ value, source }: { value: string; source?: object }) {
	const { fontSize } = useResolveClassNames(CODE_SIZE);
	const codeSize = typeof fontSize === "number" ? fontSize : FALLBACK_CODE_SIZE;
	const surrounding = useContext(SurroundingTextContext);
	const around = useResolveClassNames(surrounding.classes);
	const prose = useResolveClassNames(PROSE);
	const aroundSize = typeof around.fontSize === "number" ? around.fontSize : FALLBACK_PROSE_SIZE;
	const size = surrounding.heading
		? headingCodeSize(
				codeSize,
				aroundSize,
				typeof prose.fontSize === "number" ? prose.fontSize : FALLBACK_PROSE_SIZE,
			)
		: codeSize;
	const sizeStyle = surrounding.heading ? { fontSize: size } : undefined;
	// React Native scales a `Text`'s size and line height by the reader's text size.
	const { fontScale } = useWindowDimensions();
	const shift = chipShift(
		size * fontScale,
		aroundSize * fontScale,
		typeof around.lineHeight === "number" ? around.lineHeight * fontScale : undefined,
		PixelRatio.get(),
	);
	const { highlights, active, press } = useHighlights(source);
	if (!isChip(value)) {
		return (
			<Text className={`${CODE_TEXT} ${CODE_SIZE}`} style={sizeStyle}>
				{source ? <MarkedText source={source} value={value} code={true} /> : value}
			</Text>
		);
	}
	// A highlight over the whole chip colours the chip, which a nested run's background cannot round.
	// Another thread's highlight on part of the chip still draws its own run on top, with its press.
	const all = highlights ?? [];
	const covers = (highlight: Highlight) => highlight.start <= 0 && highlight.end >= value.length;
	const threadIds = all.filter(covers).map((highlight) => highlight.threadId);
	const highlightClass =
		threadIds.length === 0 ? null : threadIds.includes(active ?? "") ? HIGHLIGHT_ACTIVE : HIGHLIGHT;
	const runs = source !== undefined && (highlightClass === null || !all.every(covers));
	return (
		<View
			style={{ transform: [{ translateY: shift }] }}
			className={`rounded-xs px-1 ${highlightClass ?? CODE_BACKGROUND}`}
		>
			<Text
				className={`${CODE_TEXT} ${CODE_SIZE}`}
				style={sizeStyle}
				onPress={highlightClass && !runs && press ? () => press(threadIds) : undefined}
			>
				{runs ? <MarkedText source={source} value={value} code={true} /> : value}
			</Text>
		</View>
	);
}

/** `--size-sm` and `--size-prose`, until the stylesheet answers. */
const FALLBACK_CODE_SIZE = 13;
const FALLBACK_PROSE_SIZE = 16.5;

export function Anchor({
	href,
	onPress,
	children,
}: Children & { href: string; title: string | null; onPress?: () => void }) {
	return (
		<Link href={href} onPress={onPress}>
			<InsideLinkContext value={true}>{children}</InsideLinkContext>
		</Link>
	);
}

/**
 * An image at the width of the text, as tall as its aspect ratio makes it once it loads; the
 * environment's `renderImage` when it has one (the app's expo-image).
 */
export function Picture({ src, alt, title, width, height }: ImageView) {
	const { renderImage } = useDocumentEnvironment();
	if (renderImage) return renderImage({ src, alt, title, width, height });
	return (
		<Image
			source={{ uri: src }}
			alt={alt}
			accessibilityLabel={alt}
			resizeMode="contain"
			className="my-2 h-48 w-full rounded-md"
		/>
	);
}

/** A line break, as a run of text, so it is safe in a view too (a `<br>` on its own line). */
export function LineBreak() {
	return <Text>{"\n"}</Text>;
}

export function SectionHeading({
	level,
	id,
	className = "",
	block,
	children,
}: Children & Block & { level: 1 | 2 | 3 | 4 | 5 | 6; id: string; className?: string }) {
	const compact = useContext(CompactTextContext);
	if (compact)
		return (
			<Text role="heading" aria-level={level} className={`mt-2 mb-0.5 ${COMPACT_HEADING}`}>
				<SurroundingTextContext value={{ classes: COMPACT_HEADING, heading: false }}>
					{children}
				</SurroundingTextContext>
			</Text>
		);
	return (
		<SelectableOr
			block={block}
			look={{
				text: headingClasses(level),
				spacing: `mt-6 mb-2 ${className}`,
				heading: level,
				nativeID: id,
			}}
			fallback={
				<Heading level={level} nativeID={id} className={`mt-6 mb-2 ${className}`}>
					<SurroundingTextContext value={{ classes: headingClasses(level), heading: true }}>
						{children}
					</SurroundingTextContext>
				</Heading>
			}
		/>
	);
}

export function FootnoteRef({
	number,
}: {
	id: string;
	target: string;
	describedBy: string;
	number: number | undefined;
}) {
	return <Text className={FOOTNOTE}>{`[${number ?? "?"}]`}</Text>;
}

/** Phrasing elements a document may write, by how the app draws their text. */
const PHRASING: Record<string, string> = {
	b: "font-semibold text-text-heading",
	strong: "font-semibold text-text-heading",
	i: "italic",
	em: "italic",
	u: "underline",
	s: "line-through",
	mark: "bg-status-warn-bg",
	small: "text-[length:var(--size-sm)]",
	sub: "text-[length:var(--size-xs)]",
	sup: "text-[length:var(--size-xs)]",
	abbr: "underline decoration-dotted",
	span: "",
	summary: "font-semibold",
};

/**
 * One of the lowercase elements a document may write, drawn with what React Native has: text
 * styles for the phrasing ones, a key cap for `kbd`, views for `details` and the table parts
 * (a table is laid out one row under another, and scrolls sideways when wider than the screen). An image is drawn like a Markdown image.
 */
export function RawElement({
	tag,
	props,
	onPress,
	children,
}: {
	tag: string;
	props: Record<string, unknown>;
	/** For an `<a>`: what pressing it does, as for a Markdown link (`Anchor`). */
	onPress?: () => void;
	children?: ReactNode;
}) {
	if (tag === "br") return <LineBreak />;
	if (tag === "a")
		return typeof props.href === "string" ? (
			<Anchor href={props.href} title={null} onPress={onPress}>
				{children}
			</Anchor>
		) : (
			// An anchor with nowhere to go is its text, and does nothing when pressed.
			<Text>{children}</Text>
		);
	if (tag === "img")
		return (
			<Picture
				src={String(props.src ?? "")}
				alt={String(props.alt ?? "")}
				title={null}
				width={cssPixels(props.width)}
				height={cssPixels(props.height)}
			/>
		);
	if (tag === "kbd") return <Kbd>{children}</Kbd>;
	if (tag in PHRASING) return <Text className={PHRASING[tag]}>{children}</Text>;
	// A table scrolls sideways in its own box, so a wide one never widens a narrow screen.
	if (tag === "table")
		return (
			<ScrollView horizontal={true} className="my-2">
				<View>{children}</View>
			</ScrollView>
		);
	if (tag === "tr") return <View className="flex-row gap-4">{children}</View>;
	if (tag === "td" || tag === "th")
		return <Text className={`${PROSE} ${tag === "th" ? "font-semibold" : ""}`}>{children}</Text>;
	// Only the elements whose children are blocks (`nodes.tsx` gives them a line of text for any
	// bare run) are views; anything else is text, so a string never lands in a view.
	if (BLOCK_TAGS.has(tag)) return <View className="my-1">{children}</View>;
	return <Text>{children}</Text>;
}

/** An `<img>` attribute's length in CSS pixels ("96", "96px"); none for a percentage or junk. */
function cssPixels(value: unknown): number | undefined {
	if (typeof value !== "string" && typeof value !== "number") return undefined;
	const match = /^\s*(\d+(?:\.\d+)?)\s*(?:px)?\s*$/.exec(String(value));
	const pixels = match ? Number(match[1]) : Number.NaN;
	return pixels > 0 ? pixels : undefined;
}

/** The elements drawn as a view of blocks, besides `table` and `tr`. */
const BLOCK_TAGS = new Set(["details", "thead", "tbody"]);

export function FailedSection({ node }: { node: ErrorNode }) {
	return (
		<View
			nativeID={node.id}
			role="alert"
			className="my-2 rounded border border-status-danger-fg/30 bg-status-danger-bg p-4"
		>
			<Text className="mb-2 font-sans font-semibold text-[length:var(--size-sm)] text-status-danger-fg">
				{`This section could not be read: ${node.message}`}
			</Text>
			<Text className="font-mono text-[length:var(--size-xs)] text-status-danger-fg">
				{node.source}
			</Text>
		</View>
	);
}

export function Placeholder({ text, inline }: { text: string; inline: boolean }) {
	if (inline) return <Text className="text-text-subtle">{`[${text}]`}</Text>;
	return (
		<View className="my-2 rounded border border-dashed border-border-default p-3">
			<Text className="font-sans text-[length:var(--size-sm)] text-text-subtle">{text}</Text>
		</View>
	);
}
