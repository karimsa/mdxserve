import { Platform, Text, View } from "react-native";
import { groupByTag, type ExplorerOperation } from "@mdxserve/client/api-explorer/operations";
import { Pressable } from "../../primitives/Pressable";
import { webProps } from "../../primitives/web-props";
import { useExplorer } from "./context";
import { OperationDetail } from "./OperationDetail";
import { Arrows, Description, DIRECTIONS, MethodBadge, PathText, Disclosure } from "./parts";

/** The DOM id of an operation's row, which Release notes and the chart scroll to. */
export function operationRowId(blockId: string, operation: string): string {
	return `~api-${blockId}-${operation.replace(/[^A-Za-z0-9]+/g, "-")}`;
}

function OperationRow({
	blockId,
	row,
	open,
	onToggle,
}: {
	blockId: string;
	row: ExplorerOperation;
	open: boolean;
	onToggle(): void;
}) {
	const { settings, registerRow } = useExplorer();
	const removed = row.verdict?.status === "removed";
	const rowId = operationRowId(blockId, row.key);
	const arrows = settings.compatibilityNotes && row.verdict ? row.verdict : null;
	// What VoiceOver reads for the row in the app: what the web's row says in its text, with the
	// arrows in words. The summary is read even where the row has no room to show it.
	const spoken = [
		`${row.operation.method} ${row.operation.path}`,
		row.operation.summary,
		removed ? "removed" : null,
		arrows?.breaksExistingClients ? DIRECTIONS.breaks.text : null,
		arrows?.needsNewServer ? DIRECTIONS.needs.text : null,
	]
		.filter(Boolean)
		.join(", ");
	return (
		<>
			<Pressable
				ref={((element: unknown) => registerRow(row.key, element)) as never}
				nativeID={rowId}
				accessibilityLabel={Platform.OS === "web" ? undefined : spoken}
				aria-expanded={open}
				onPress={onToggle}
				{...webProps({ "aria-controls": open ? `${rowId}~detail` : undefined })}
				className={`min-h-[42px] w-full flex-row items-center gap-2.5 border-t border-border-subtle px-[18px] py-2 web:scroll-mt-32 web:hover:bg-surface-hover ${
					open ? "bg-surface-sunken" : ""
				}`}
			>
				<MethodBadge method={row.operation.method} />
				<PathText
					path={row.operation.path}
					removed={removed}
					className="shrink text-[length:13px]"
				/>
				<Text
					numberOfLines={1}
					className="min-w-0 flex-1 font-sans font-normal text-[length:13.5px] text-text-muted max-sm:hidden"
				>
					{row.operation.summary ?? ""}
				</Text>
				<View className="ml-auto flex-row items-center gap-2 max-sm:ml-auto">
					{arrows ? (
						<Arrows breaks={arrows.breaksExistingClients} needs={arrows.needsNewServer} />
					) : null}
					<Disclosure open={open} size="sm" />
				</View>
			</Pressable>
			{open ? <OperationDetail row={row} nativeID={`${rowId}~detail`} /> : null}
		</>
	);
}

/**
 * The API explorer view's list: the operations grouped by tag, each a row that opens to its
 * detail (S39).
 */
export function OperationList({
	blockId,
	rows,
	open,
	onToggle,
}: {
	blockId: string;
	rows: readonly ExplorerOperation[];
	open: ReadonlySet<string>;
	onToggle(operation: string): void;
}) {
	const { spec, before } = useExplorer();
	return (
		<>
			{groupByTag(spec, before, rows).map((group) => (
				<View key={group.name}>
					<View className="flex-row flex-wrap items-baseline gap-x-2.5 px-[18px] pt-3.5 pb-1.5">
						<Text
							role="heading"
							aria-level={3}
							className="font-sans font-bold leading-[1.3] text-[length:14px] text-text-heading"
						>
							{group.name}
						</Text>
						<Description
							nodes={group.description}
							className="text-[length:13px] text-text-subtle"
						/>
					</View>
					{group.operations.map((row) => (
						<OperationRow
							key={row.key}
							blockId={blockId}
							row={row}
							open={open.has(row.key)}
							onToggle={() => onToggle(row.key)}
						/>
					))}
				</View>
			))}
		</>
	);
}
