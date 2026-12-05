import { useMemo } from "react";
import { Platform, Text, View } from "react-native";
import type { ExplorerOperation } from "@mdxserve/client/api-explorer/operations";
import { usedBy, type TypeRow, type TypeUse } from "@mdxserve/client/api-explorer/types";
import { Pressable } from "../../primitives/Pressable";
import { webProps } from "../../primitives/web-props";
import { useExplorer } from "./context";
import { Description, Disclosure, Eyebrow, MARK_LABELS, MarkPill } from "./parts";
import { OperationChip } from "./ReleaseNotes";
import { ShapeViewer } from "./ShapeViewer";

/**
 * The DOM id of a type's row, which a type name in a Schema or Code view scrolls to (TS28).
 * Every character that is not a letter or digit is written as its code point, so two names
 * (`Foo-Bar`, `Foo.Bar`) never share an id.
 */
export function typeRowId(blockId: string, type: string): string {
	const encoded = type.replace(
		/[^A-Za-z0-9]/gu,
		(character) => `_${character.codePointAt(0)?.toString(16)}_`,
	);
	return `~api-${blockId}-type-${encoded}`;
}

/** Where an operation uses a type, as its chip says: "request", "200", "parameters, 404". */
function whereText(use: TypeUse): string {
	return use.parts
		.map((part) => (part.startsWith("response:") ? part.slice("response:".length) : part))
		.join(", ");
}

/**
 * An opened type (TS26): its description, its shape viewer with the controls of any shape, and
 * the operations that use it directly, each a chip that opens and scrolls to the operation.
 */
function TypeDetail({
	row,
	operations,
	onJump,
	nativeID,
}: {
	row: TypeRow;
	operations: readonly ExplorerOperation[];
	onJump(operation: string): void;
	nativeID: string;
}) {
	const explorer = useExplorer();
	const { spec, before } = explorer;
	const shape = { name: row.name, root: { kind: "named" as const, name: row.name } };
	// A type's own name is no link inside its own row.
	const typeLinks = useMemo(
		() => ({
			types: explorer.typeLinks.types.filter((type) => type !== row.name),
			onOpen: explorer.typeLinks.onOpen,
		}),
		[explorer.typeLinks, row.name],
	);
	const uses = usedBy(row.current ? spec : (before ?? spec), row.name);
	const chips = uses.flatMap((use) => {
		const operation = operations.find((candidate) => candidate.key === use.operation);
		return operation ? [{ use, operation }] : [];
	});
	return (
		<View nativeID={nativeID} className="gap-4 border-t border-border-subtle px-[18px] pt-3.5 pb-5">
			<Description nodes={row.description} className="max-w-[62ch] text-text-body" />
			<ShapeViewer
				label="Shape"
				name={`${row.name} type`}
				mediaType={null}
				before={row.previous ? { shape, shapes: before?.shapes ?? {} } : null}
				after={row.current ? { shape, shapes: spec.shapes } : null}
				comparing={false}
				at={{ shape: row.name }}
				differences={explorer.differences}
				settings={explorer.settings}
				onSettingsChange={explorer.onSettingsChange}
				typeLinks={typeLinks}
			/>
			<View className="gap-2">
				<Eyebrow>Used by</Eyebrow>
				{chips.length > 0 ? (
					<View className="flex-row flex-wrap gap-1.5">
						{chips.map(({ use, operation }) => (
							<OperationChip
								key={use.operation}
								row={operation}
								onJump={onJump}
								detail={whereText(use)}
							/>
						))}
					</View>
				) : (
					<Text className="font-sans text-[length:13px] text-text-subtle">
						No operation uses it directly.
					</Text>
				)}
			</View>
		</View>
	);
}

function TypeRowView({
	blockId,
	row,
	open,
	onToggle,
	operations,
	onJump,
}: {
	blockId: string;
	row: TypeRow;
	open: boolean;
	onToggle(): void;
	operations: readonly ExplorerOperation[];
	onJump(operation: string): void;
}) {
	const { registerRow } = useExplorer();
	const rowId = typeRowId(blockId, row.name);
	const removed = row.mark === "removed";
	const spoken = [row.name, row.summary, row.mark === "same" ? null : MARK_LABELS[row.mark]]
		.filter(Boolean)
		.join(", ");
	return (
		<>
			<Pressable
				ref={((element: unknown) => registerRow(`type:${row.name}`, element)) as never}
				nativeID={rowId}
				accessibilityLabel={Platform.OS === "web" ? undefined : spoken}
				aria-expanded={open}
				onPress={onToggle}
				{...webProps({ "aria-controls": open ? `${rowId}~detail` : undefined })}
				className={`min-h-[42px] w-full flex-row items-center gap-2.5 border-t border-border-subtle px-[18px] py-2 web:scroll-mt-32 web:hover:bg-surface-hover ${
					open ? "bg-surface-sunken" : ""
				}`}
			>
				<Text
					className={`min-w-0 shrink font-mono font-semibold leading-[1.4] text-[length:13px] web:[overflow-wrap:anywhere] ${
						removed ? "text-text-subtle line-through" : "text-text-heading"
					}`}
				>
					{row.name}
				</Text>
				<Text
					numberOfLines={1}
					className="min-w-0 flex-1 font-sans font-normal text-[length:13.5px] text-text-muted"
				>
					{row.summary}
				</Text>
				<View className="ml-auto flex-row items-center gap-2">
					<MarkPill mark={row.mark} />
					<Disclosure open={open} size="sm" />
				</View>
			</Pressable>
			{open ? (
				<TypeDetail
					row={row}
					operations={operations}
					onJump={onJump}
					nativeID={`${rowId}~detail`}
				/>
			) : null}
		</>
	);
}

/**
 * The Types section, after the last group of operations (TS25): one row per declared type, each
 * opening to its detail. Nothing when no type is left to show.
 */
export function TypesSection({
	blockId,
	rows,
	open,
	onToggle,
	operations,
	onJump,
}: {
	blockId: string;
	/** The type rows the filter leaves. */
	rows: readonly TypeRow[];
	open: ReadonlySet<string>;
	onToggle(type: string): void;
	/** Every operation of either spec, which a "Used by" chip names. */
	operations: readonly ExplorerOperation[];
	/** Opens an operation and scrolls to it. */
	onJump(operation: string): void;
}) {
	if (rows.length === 0) return null;
	return (
		<View>
			<View className="px-[18px] pt-3.5 pb-1.5">
				<Text
					role="heading"
					aria-level={3}
					className="font-sans font-bold leading-[1.3] text-[length:14px] text-text-heading"
				>
					Types
				</Text>
			</View>
			{rows.map((row) => (
				<TypeRowView
					key={row.name}
					blockId={blockId}
					row={row}
					open={open.has(row.name)}
					onToggle={() => onToggle(row.name)}
					operations={operations}
					onJump={onJump}
				/>
			))}
		</View>
	);
}
