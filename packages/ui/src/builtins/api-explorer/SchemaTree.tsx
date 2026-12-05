import { useState } from "react";
import { Text, View } from "react-native";
import type { SchemaRow } from "@mdxserve/client/api-explorer/schema-tree";
import { Pressable } from "../../primitives/Pressable";
import {
	Chip,
	CompatibilityChips,
	Description,
	MARK_LABELS,
	MARK_SIGNS,
	MARK_TEXT,
	Disclosure,
	LinkedText,
	type SpelledLinks,
} from "./parts";

const ROW_TINTS = {
	same: "",
	added: "bg-status-ok-bg/45 border-l-[3px] border-l-status-ok-fg",
	removed: "bg-status-danger-bg/45 border-l-[3px] border-l-status-danger-fg",
	changed: "bg-status-warn-bg/40 border-l-[3px] border-l-status-warn-fg",
} as const;

/** Whether a row or any row under it is marked, so it opens to show them. */
function holdsMarks(row: SchemaRow): boolean {
	return row.children.some((child) => child.mark !== "same" || holdsMarks(child));
}

function RowLine({
	row,
	notes,
	open,
	onToggle,
	links,
}: {
	row: SchemaRow;
	notes: boolean;
	/** Null for a row with no fields under it, which does not open. */
	open: boolean | null;
	onToggle(): void;
	links: SpelledLinks | null;
}) {
	const removed = row.mark === "removed";
	const head = (
		<>
			{open !== null ? <Disclosure open={open} size={12} className="self-center" /> : null}
			{row.mark !== "same" ? (
				<Text
					aria-label={MARK_LABELS[row.mark]}
					className={`w-[1ch] font-mono font-bold leading-[1.4] text-[length:13px] ${MARK_TEXT[row.mark]}`}
				>
					{MARK_SIGNS[row.mark]}
				</Text>
			) : null}
			<Text
				className={`font-mono font-semibold leading-[1.4] text-[length:13px] text-text-heading ${removed ? "line-through" : ""}`}
			>
				{row.name}
			</Text>
		</>
	);
	return (
		<View className="min-w-0 flex-row flex-wrap items-baseline gap-x-2.5 gap-y-1">
			{/* Only the name opens the row, so a type name after it can be a control of its own. */}
			{open !== null ? (
				<Pressable
					aria-expanded={open}
					aria-label={`${row.name}, ${open ? "hide" : "show"} its fields`}
					onPress={onToggle}
					className="-mx-1 flex-row items-baseline gap-x-2.5 rounded px-1 web:hover:bg-surface-hover"
				>
					{head}
				</Pressable>
			) : (
				head
			)}
			<Text
				className={`font-mono font-medium leading-[1.4] text-[length:12px] text-syntax-keyword ${removed ? "line-through" : ""}`}
			>
				<LinkedText text={row.type} links={links} />
				{row.nullable ? " | null" : ""}
			</Text>
			{row.place ? (
				<Text className="font-mono font-medium leading-[1.4] text-[length:11px] text-text-subtle">
					{row.place}
				</Text>
			) : null}
			{row.required ? (
				<Text className="font-mono font-semibold uppercase leading-[1.2] tracking-[0.06em] text-[length:10.5px] text-status-danger-fg">
					required
				</Text>
			) : null}
			{row.deprecated ? (
				<Text className="font-mono font-semibold uppercase leading-[1.2] tracking-[0.06em] text-[length:10.5px] text-status-warn-fg">
					deprecated
				</Text>
			) : null}
			{notes && row.mark === "changed"
				? row.details.map((detail) => (
						<Chip key={detail} tone="warn">
							{detail}
						</Chip>
					))
				: null}
			{notes ? (
				<CompatibilityChips breaks={row.breaksExistingClients} needs={row.needsNewServer} />
			) : null}
		</View>
	);
}

function RowView({
	row,
	notes,
	links,
}: {
	row: SchemaRow;
	notes: boolean;
	links: SpelledLinks | null;
}) {
	const expandable = row.children.length > 0;
	const [open, setOpen] = useState(() => holdsMarks(row));
	return (
		<View>
			<View className={`border-t border-border-subtle px-3 py-2 ${ROW_TINTS[row.mark]}`}>
				<RowLine
					row={row}
					notes={notes}
					open={expandable ? open : null}
					onToggle={() => setOpen((isOpen) => !isOpen)}
					links={links}
				/>
				<Description nodes={row.description} className="mt-0.5 max-w-[62ch]" />
				{row.facts.length > 0 ? (
					<View className="mt-1 flex-row flex-wrap gap-1">
						{row.facts.map((fact) => (
							<Chip key={fact}>{fact}</Chip>
						))}
					</View>
				) : null}
				{row.recursive ? (
					<Text className="mt-1 font-sans font-normal text-[length:var(--size-xs)] text-text-subtle">
						Its fields are shown above.
					</Text>
				) : null}
			</View>
			{expandable && open ? (
				<View className="ml-3 border-l-2 border-l-border-default">
					{row.children.map((child) => (
						<RowView key={child.key} row={child} notes={notes} links={links} />
					))}
				</View>
			) : null}
		</View>
	);
}

/** The Schema view: a shape's fields as a tree, with each difference marked in Diff (S44). */
export function SchemaTree({
	rows,
	notes,
	links = null,
}: {
	rows: readonly SchemaRow[];
	notes: boolean;
	/** The declared type names that are links in a field's type (TS28); none when null. */
	links?: SpelledLinks | null;
}) {
	return (
		<View className="bg-surface-card [&>*:first-child>*:first-child]:border-t-0">
			{rows.map((row) => (
				<RowView key={row.key} row={row} notes={notes} links={links} />
			))}
		</View>
	);
}
