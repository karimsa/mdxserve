import { Fragment, type ReactNode } from "react";
import { Platform, Text, View } from "react-native";
import type { DescriptionNodes, Operation } from "@mdxserve/client/api-explorer/model";
import { methodLabel } from "@mdxserve/client/api-explorer/signature";
import type { LineMark } from "@mdxserve/client/api-explorer/lines";
import { linkPieces } from "@mdxserve/client/api-explorer/types";
import { CompactTextContext } from "../../document/compact-text";
import { NodeList } from "../../document/nodes";
import { Icon } from "../../primitives/Icon";
import { useWording } from "./context";
import { PathBreak } from "./path-break";

/** Each HTTP method's badge colours; any other method is neutral. */
const METHOD_TONES: Readonly<Record<string, string>> = {
	GET: "bg-status-info-bg text-status-info-fg",
	POST: "bg-status-ok-bg text-status-ok-fg",
	PUT: "bg-status-warn-bg text-status-warn-fg",
	PATCH: "bg-status-note-bg text-status-note-fg",
	DELETE: "bg-status-danger-bg text-status-danger-fg",
};

/** An operation's method as a coloured badge of fixed width. */
export function MethodBadge({ method, small = false }: { method: string; small?: boolean }) {
	return (
		<Text
			className={`shrink-0 rounded-[5px] text-center font-mono font-semibold tracking-[0.04em] ${
				small
					? "w-[46px] py-[3px] text-[length:10px] web:leading-none"
					: "w-[58px] py-[5px] text-[length:11px] web:leading-none"
			} ${METHOD_TONES[method] ?? "bg-surface-hover text-text-muted"}`}
		>
			{method}
		</Text>
	);
}

/** A path with its `{parameters}` in the accent colour, struck through when the operation was removed. */
export function PathText({
	path,
	removed = false,
	className = "",
}: {
	path: string;
	removed?: boolean;
	className?: string;
}) {
	// Each slash is a piece of its own, followed by a place the path may wrap.
	const pieces = path.split(/(\{[^}]+\}|\/)/).filter(Boolean);
	return (
		<Text
			className={`min-w-0 font-mono font-medium leading-[1.4] web:[overflow-wrap:anywhere] ${
				removed ? "text-text-subtle line-through" : "text-text-heading"
			} ${className}`}
		>
			{pieces.map((piece, index) =>
				piece.startsWith("{") ? (
					<Text key={index} className="text-text-accent">
						{piece}
					</Text>
				) : piece === "/" ? (
					<Fragment key={index}>
						/
						<PathBreak />
					</Fragment>
				) : (
					piece
				),
			)}
		</Text>
	);
}

/**
 * How a chip or the chart names an operation: its method's badge and its path, or a code
 * interface's `Service.method` with no HTTP word (TS30). Struck through when it was removed.
 */
export function OperationName({
	operation,
	removed = false,
	small = false,
	className = "",
}: {
	operation: Operation;
	removed?: boolean;
	small?: boolean;
	className?: string;
}) {
	if (operation.name !== null)
		return (
			<Text
				className={`min-w-0 font-mono font-medium leading-[1.4] web:[overflow-wrap:anywhere] ${
					removed ? "text-text-subtle line-through" : "text-text-heading"
				} ${className}`}
			>
				{methodLabel(operation)}
			</Text>
		);
	return (
		<>
			<MethodBadge method={operation.method} small={small} />
			<PathText path={operation.path} removed={removed} className={className} />
		</>
	);
}

/** A spec's description: document nodes, drawn by the reader's own renderers. */
export function Description({
	nodes,
	className = "",
}: {
	nodes: DescriptionNodes | null;
	className?: string;
}) {
	if (!nodes || nodes.length === 0) return null;
	return (
		<View
			className={`web:block min-w-0 font-sans font-normal leading-[1.55] text-[length:var(--size-sm)] text-text-muted [&>*+*]:mt-2 ${className}`}
		>
			<CompactTextContext value={true}>
				<NodeList nodes={nodes} />
			</CompactTextContext>
		</View>
	);
}

/** A small rounded chip of monospaced text. */
export function Chip({
	children,
	tone = "neutral",
}: {
	children: ReactNode;
	tone?: "neutral" | "warn";
}) {
	return (
		<Text
			className={`rounded-[5px] px-1.5 py-0.5 font-mono font-medium leading-[1.3] text-[length:11.5px] ${
				tone === "warn"
					? "bg-status-warn-bg text-status-warn-fg"
					: "bg-surface-hover text-text-muted"
			}`}
		>
			{children}
		</Text>
	);
}

/** The sign a mark is drawn with. */
export const MARK_SIGNS: Readonly<Record<LineMark, string>> = {
	same: " ",
	added: "+",
	removed: "−",
	changed: "~",
};

export const MARK_TEXT: Readonly<Record<LineMark, string>> = {
	same: "text-text-subtle",
	added: "text-status-ok-fg",
	removed: "text-status-danger-fg",
	changed: "text-status-warn-fg",
};

export const MARK_LABELS: Readonly<Record<LineMark, string>> = {
	same: "Unchanged",
	added: "Added",
	removed: "Removed",
	changed: "Changed",
};

const MARK_PILLS: Readonly<Record<LineMark, string>> = {
	same: "",
	added: "bg-status-ok-bg text-status-ok-fg",
	removed: "bg-status-danger-bg text-status-danger-fg",
	changed: "bg-status-warn-bg text-status-warn-fg",
};

/** Added, Removed or Changed as a pill with the word; nothing for a row that is the same. */
export function MarkPill({ mark }: { mark: LineMark }) {
	if (mark === "same") return null;
	return (
		<Text
			className={`rounded-full px-[7px] py-[3px] font-mono font-semibold leading-[1.2] text-[length:11px] ${MARK_PILLS[mark]}`}
		>
			{MARK_LABELS[mark]}
		</Text>
	);
}

/** Where a shape's declared type names are links (TS28): the types, and what opens one. */
export interface TypeLinks {
	/** The types whose names are links: every declared type but the one being shown. */
	types: readonly string[];
	onOpen(type: string): void;
}

/** How a view writes the type names that are links (`typeSpellings`), and what opens one. */
export interface SpelledLinks {
	spellings: ReadonlyMap<string, string>;
	onOpen(type: string): void;
}

/** Text with each declared type's name in it a `TypeLink`, when `links` allows (TS28). */
export function LinkedText({ text, links }: { text: string; links: SpelledLinks | null }) {
	if (!links) return text;
	return (
		<>
			{linkPieces(text, links.spellings).map((piece, index) =>
				piece.type ? (
					<TypeLink key={index} type={piece.type} onOpen={links.onOpen}>
						{piece.text}
					</TypeLink>
				) : (
					piece.text
				),
			)}
		</>
	);
}

/**
 * A declared type's name in the Schema or Code view, which opens that type's row in the Types
 * section and scrolls to it (TS28): a button inside the text on the web, pressable text in the
 * app.
 */
function TypeLink({
	type,
	children,
	onOpen,
}: {
	type: string;
	children: string;
	onOpen(type: string): void;
}) {
	return (
		<Text
			role="button"
			aria-label={`Go to type ${type}`}
			onPress={() => onOpen(type)}
			className="text-text-link underline web:cursor-pointer web:hover:text-text-link-hover"
		>
			{children}
		</Text>
	);
}

/**
 * The two directions a difference can be incompatible in, as the explorer draws them. Their words
 * depend on the interface type: `useWording`.
 */
export const DIRECTIONS = {
	breaks: {
		arrow: "←",
		tone: "text-status-danger-fg",
		soft: "bg-status-danger-bg text-status-danger-fg",
	},
	needs: {
		arrow: "→",
		tone: "text-status-info-fg",
		soft: "bg-status-info-bg text-status-info-fg",
	},
} as const;

/** The ← and → of a difference or an operation, each in its colour. */
export function Arrows({ breaks, needs }: { breaks: boolean; needs: boolean }) {
	const words = useWording();
	if (!breaks && !needs) return null;
	return (
		<Text className="font-mono font-semibold web:leading-none text-[length:var(--size-sm)]">
			{breaks ? (
				<Text className={DIRECTIONS.breaks.tone} aria-label={words.breaks}>
					{DIRECTIONS.breaks.arrow}
				</Text>
			) : null}
			{breaks && needs ? " " : null}
			{needs ? (
				<Text className={DIRECTIONS.needs.tone} aria-label={words.needs}>
					{DIRECTIONS.needs.arrow}
				</Text>
			) : null}
		</Text>
	);
}

/** "← breaks existing clients" and "→ needs the new server" (or a code interface's words) as chips. */
export function CompatibilityChips({ breaks, needs }: { breaks: boolean; needs: boolean }) {
	const words = useWording();
	return (
		<>
			{breaks ? (
				<Text
					className={`rounded-[5px] px-1.5 py-0.5 font-mono font-medium leading-[1.3] text-[length:11.5px] ${DIRECTIONS.breaks.soft}`}
				>
					{`${DIRECTIONS.breaks.arrow} ${words.breaks}`}
				</Text>
			) : null}
			{needs ? (
				<Text
					className={`rounded-[5px] px-1.5 py-0.5 font-mono font-medium leading-[1.3] text-[length:11.5px] ${DIRECTIONS.needs.soft}`}
				>
					{`${DIRECTIONS.needs.arrow} ${words.needs}`}
				</Text>
			) : null}
		</>
	);
}

/** A small label in capitals over a section: "PARAMETERS", "RESPONSES". */
export function Eyebrow({ children }: { children: ReactNode }) {
	return (
		<Text className="font-mono font-semibold uppercase leading-[1.2] tracking-[0.09em] text-[length:11px] text-text-subtle">
			{children}
		</Text>
	);
}

/** The title of an opened operation's two halves: "Request" and "Response". */
export function SectionTitle({ children }: { children: ReactNode }) {
	return (
		<Text
			role="heading"
			aria-level={4}
			className="font-sans font-bold leading-[1.3] text-[length:14px] text-text-heading"
		>
			{children}
		</Text>
	);
}

/**
 * A disclosure row's chevron: right when closed, down when open. The web turns one chevron a
 * quarter, with a transition unless the reader reduces motion; the app draws the other chevron,
 * since an SVG glyph takes no CSS rotation there.
 */
export function Disclosure({
	open,
	size,
	className = "",
}: {
	open: boolean;
	size: "sm" | number;
	className?: string;
}) {
	if (Platform.OS !== "web")
		return (
			<Icon
				name={open ? "chevron-down" : "chevron-right"}
				size={size}
				className={`text-text-subtle ${className}`}
			/>
		);
	return (
		<Icon
			name="chevron-right"
			size={size}
			className={`${className ? `${className} ` : ""}text-text-subtle web:transition-transform motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
		/>
	);
}
