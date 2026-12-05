import { Text, View } from "react-native";
import type { DiffLine } from "@mdxserve/client/api-explorer/lines";
import type { Wording } from "@mdxserve/client/api-explorer/wording";
import { CodeScroller, Pinned } from "./CodeScroller";
import { useWording } from "./context";
import {
	DIRECTIONS,
	MARK_LABELS,
	MARK_SIGNS,
	MARK_TEXT,
	LinkedText,
	type SpelledLinks,
} from "./parts";

const ROW_TINTS = {
	same: "",
	added: "bg-status-ok-bg/60",
	removed: "bg-status-danger-bg/60",
	changed: "bg-status-warn-bg/45",
} as const;

/** Opaque, so code scrolled under the pinned gutter does not show through. */
const GUTTER_TINTS = {
	same: "bg-code-bg",
	added: "bg-status-ok-bg",
	removed: "bg-status-danger-bg",
	changed: "bg-status-warn-bg",
} as const;

const TOKEN =
	/("(?:[^"\\]|\\.)*"\s*:)|("(?:[^"\\]|\\.)*"|`[^`]*`)|(#\[[^\]]*\]|@[A-Za-z]+)|\b(true|false|null|None|interface|type|struct|class|record|public|pub|TypedDict|NotRequired|Literal|Option|Vec|List|string|number|boolean|unknown|str|int|float|bool|bytes|int32|int64|float32|float64|i32|i64|f32|f64|long|double|any|Blob)\b|(-?\b\d+(?:\.\d+)?\b)/g;

const TONES = [
	"text-syntax-attr",
	"text-syntax-string",
	"text-syntax-tag",
	"text-syntax-keyword",
	"text-syntax-number",
];

/** A line of code or JSON with its keys, strings, keywords and numbers in the syntax colours. */
function Painted({ text, links }: { text: string; links: SpelledLinks | null }) {
	const pieces: Array<{ text: string; tone: string | null }> = [];
	let last = 0;
	for (const match of text.matchAll(TOKEN)) {
		const start = match.index ?? 0;
		if (start > last) pieces.push({ text: text.slice(last, start), tone: null });
		const group = match.slice(1).findIndex((value) => value !== undefined);
		pieces.push({ text: match[0], tone: TONES[group] ?? null });
		last = start + match[0].length;
	}
	if (last < text.length) pieces.push({ text: text.slice(last), tone: null });
	return (
		<>
			{pieces.map((piece, index) =>
				piece.tone ? (
					<Text key={index} className={piece.tone}>
						<LinkedText text={piece.text} links={links} />
					</Text>
				) : (
					<LinkedText key={index} text={piece.text} links={links} />
				),
			)}
		</>
	);
}

/**
 * What changed on a line and its compatibility notes. With the notes switched off (S49) a line
 * carries no note at all: only its mark and tint say it changed.
 */
function noteOf(line: DiffLine, notes: boolean, wording: Wording) {
	if (!notes) return null;
	const breaks = line.breaksExistingClients;
	const needs = line.needsNewServer;
	const words =
		line.details.length > 0
			? line.details.join(", ")
			: [breaks ? wording.breaks : null, needs ? wording.needs : null].filter(Boolean).join(" · ");
	if (!words && !breaks && !needs) return null;
	return (
		<>
			{breaks ? (
				<Text className={DIRECTIONS.breaks.tone}>{`${DIRECTIONS.breaks.arrow} `}</Text>
			) : null}
			{needs ? <Text className={DIRECTIONS.needs.tone}>{`${DIRECTIONS.needs.arrow} `}</Text> : null}
			{words}
		</>
	);
}

const NOTE_TEXT = "font-sans font-medium leading-[1.62] text-[length:11.5px] text-text-muted";

/** The mark of a line, pinned at the left edge while the code scrolls sideways. */
function Gutter({ line, blank = false }: { line: DiffLine; blank?: boolean }) {
	return (
		<Text
			aria-label={line.mark === "same" || blank ? undefined : MARK_LABELS[line.mark]}
			className={`z-10 w-[26px] shrink-0 select-none text-center font-mono leading-[1.62] text-[length:12.5px] web:sticky web:left-0 ${MARK_TEXT[line.mark]} ${GUTTER_TINTS[line.mark]}`}
		>
			{blank ? " " : MARK_SIGNS[line.mark]}
		</Text>
	);
}

/**
 * Example or Code: monospaced lines that scroll sideways together. In Diff each line has its
 * mark in a gutter that stays put while the code scrolls, and what changed: beside the line on a
 * wide screen, on a line of its own under it on a narrow one (below `md`, the reader's phone
 * layout), where the two could not share the row.
 */
export function CodeLines({
	lines,
	notes,
	marked,
	label,
	links = null,
}: {
	lines: readonly DiffLine[];
	/** Whether compatibility notes show (S49). */
	notes: boolean;
	/** Whether the lines carry marks (the Diff view): the gutter is drawn only then. */
	marked: boolean;
	label: string;
	/** The declared type names that are links (TS28): the Code view's, never the Example's. */
	links?: SpelledLinks | null;
}) {
	const words = useWording();
	return (
		<CodeScroller label={label}>
			<View className="min-w-full py-1.5 web:w-max native:grow">
				{lines.map((line, index) => {
					const note = marked ? noteOf(line, notes, words) : null;
					return (
						<View key={index} className={ROW_TINTS[line.mark]}>
							<View className={`flex-row items-baseline pr-3 ${marked ? "" : "pl-3"}`}>
								{marked ? (
									<Pinned>
										<Gutter line={line} />
									</Pinned>
								) : null}
								<Text className="pl-1 font-mono font-normal leading-[1.62] text-[length:12.5px] text-syntax-punct web:whitespace-pre [tab-size:4]">
									{line.text ? <Painted text={line.text} links={links} /> : " "}
								</Text>
								{note ? (
									<Text
										className={`ml-auto shrink-0 pl-6 web:whitespace-nowrap max-md:hidden ${NOTE_TEXT}`}
									>
										{note}
									</Text>
								) : null}
							</View>
							{note ? (
								<Pinned wrap>
									<View className="flex-row md:hidden">
										<Gutter line={line} blank />
										<Text
											className={`pr-3 pb-0.5 pl-1 web:sticky web:left-[26px] web:max-w-[calc(100vw-7rem)] native:shrink ${NOTE_TEXT}`}
										>
											{note}
										</Text>
									</View>
								</Pinned>
							) : null}
						</View>
					);
				})}
			</View>
		</CodeScroller>
	);
}
