import type { ReactNode } from "react";
import { Platform, Text, View } from "react-native";
import type { LineMark } from "@mdxserve/client/api-explorer/lines";
import { Pressable } from "../../primitives/Pressable";
import { Disclosure, MARK_LABELS, SectionTitle } from "./parts";
import { shapeBarClass, type FramePlace } from "./ShapeViewer";

const MARK_PILLS: Readonly<Record<LineMark, string>> = {
	same: "",
	added: "bg-status-ok-bg text-status-ok-fg",
	removed: "bg-status-danger-bg text-status-danger-fg",
	changed: "bg-status-warn-bg text-status-warn-fg",
};

/** One row of the accordion: what its header says, and the shape viewer it holds when open. */
export interface AccordionRow {
	key: string;
	/** The row's name, drawn in monospace: a status (`200`). */
	label: string;
	/** What follows the label: the response's description. */
	detail: string | null;
	/** The class of the dot before the label, coloured by kind of status; null for no dot. */
	dot: string | null;
	/** Added or removed when only one spec has the row, changed when its shape differs (TS23). */
	mark: LineMark;
	/**
	 * Draws the open row: a shape viewer with this header in its bar, at this place in the frame
	 * (TS22). Null for a row with nothing to show, which cannot be opened (TS21).
	 */
	viewer: ((frame: { header: ReactNode; inFrame: FramePlace }) => ReactNode) | null;
}

function RowHeader({
	row,
	open,
	onToggle,
}: {
	row: AccordionRow;
	open: boolean;
	onToggle(): void;
}) {
	const spoken = [row.label, row.detail, row.mark === "same" ? null : MARK_LABELS[row.mark]]
		.filter(Boolean)
		.join(", ");
	const content = (
		<>
			{row.viewer ? <Disclosure open={open} size="sm" /> : <View className="w-3.5" />}
			{row.dot ? <View className={`h-[7px] w-[7px] rounded-full ${row.dot}`} /> : null}
			<Text className="font-mono font-semibold web:leading-none text-[length:12px] text-text-heading web:group-hover:text-text-accent">
				{row.label}
			</Text>
			{row.detail ? (
				<Text className="min-w-0 shrink font-sans font-normal leading-[1.4] text-[length:13px] text-text-muted">
					{row.detail}
				</Text>
			) : null}
			{row.mark !== "same" ? (
				<Text
					className={`rounded-full px-[7px] py-[3px] font-mono font-semibold leading-[1.2] text-[length:11px] ${MARK_PILLS[row.mark]}`}
				>
					{MARK_LABELS[row.mark]}
				</Text>
			) : null}
		</>
	);
	const className = "min-w-0 shrink grow flex-row items-center gap-2 py-1";
	if (!row.viewer)
		return (
			<View
				accessible={Platform.OS !== "web"}
				accessibilityLabel={Platform.OS === "web" ? undefined : spoken}
				className={className}
			>
				{content}
			</View>
		);
	return (
		<Pressable
			aria-label={spoken}
			aria-expanded={open}
			onPress={onToggle}
			className={`group ${className}`}
		>
			{content}
		</Pressable>
	);
}

/**
 * An operation's responses as an accordion under one title (TS16): one row per response, at
 * most one open, holding that response's shape viewer (TS19, TS22). The open row's header is
 * the viewer's bar, with its controls on the right; a closed row is the same bar alone.
 */
export function ResponseAccordion({
	title,
	rows,
	open,
	onOpen,
}: {
	title: string;
	rows: readonly AccordionRow[];
	/** The key of the open row; null when none is. */
	open: string | null;
	onOpen(key: string | null): void;
}) {
	if (rows.length === 0) return null;
	return (
		<View className="gap-2">
			<SectionTitle>{title}</SectionTitle>
			<View className="rounded-lg border border-border-default native:overflow-hidden">
				{rows.map((row, index) => {
					const place = { first: index === 0, last: index === rows.length - 1 };
					const isOpen = row.viewer !== null && row.key === open;
					const header = (
						<RowHeader row={row} open={isOpen} onToggle={() => onOpen(isOpen ? null : row.key)} />
					);
					return (
						<View key={row.key} className={index > 0 ? "border-t border-border-default" : ""}>
							{isOpen && row.viewer ? (
								row.viewer({ header, inFrame: place })
							) : (
								<View className={shapeBarClass(place)}>{header}</View>
							)}
						</View>
					);
				})}
			</View>
		</View>
	);
}
