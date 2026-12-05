import { Platform, Text, View } from "react-native";
import { groupByTag, type ExplorerOperation } from "@mdxserve/client/api-explorer/operations";
import { methodRow, type MethodRow } from "@mdxserve/client/api-explorer/signature";
import { Pressable } from "../../primitives/Pressable";
import { webProps } from "../../primitives/web-props";
import { useExplorer, useWording } from "./context";
import { OperationDetail } from "./OperationDetail";
import { Arrows, Description, MethodBadge, PathText, Disclosure } from "./parts";

/** The DOM id of an operation's row, which Release notes and the chart scroll to. */
export function operationRowId(blockId: string, operation: string): string {
	return `~api-${blockId}-${operation.replace(/[^A-Za-z0-9]+/g, "-")}`;
}

/**
 * A code interface's method as its row says it (TS30): `static`, its name, its parameters' names
 * and its result's type, with no HTTP method, path or status.
 */
function MethodText({ method, removed }: { method: MethodRow; removed: boolean }) {
	return (
		<Text
			className={`min-w-0 shrink font-mono leading-[1.4] text-[length:13px] web:[overflow-wrap:anywhere] ${
				removed ? "text-text-subtle line-through" : "text-text-muted"
			}`}
		>
			{method.isStatic ? <Text className="text-text-accent">static </Text> : null}
			<Text className={`font-semibold ${removed ? "" : "text-text-heading"}`}>{method.name}</Text>
			{`(${method.parameters.join(", ")})`}
			{method.result ? (
				<>
					<Text className="text-text-subtle">{" → "}</Text>
					<Text className={removed ? "" : "text-text-body"}>{method.result}</Text>
				</>
			) : null}
		</Text>
	);
}

/** What VoiceOver reads for a method's row: its text, with the arrow in words. */
function spokenMethod(method: MethodRow): string {
	const call = `${method.isStatic ? "static " : ""}${method.name}(${method.parameters.join(", ")})`;
	return method.result ? `${call} returns ${method.result}` : call;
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
	const { settings, registerRow, spec, before } = useExplorer();
	const words = useWording();
	const removed = row.verdict?.status === "removed";
	// A code interface's method, read from the spec it came from (the before spec when removed).
	const method =
		row.operation.name === null
			? null
			: methodRow(row.operation, removed ? (before ?? spec) : spec, settings.language);
	const rowId = operationRowId(blockId, row.key);
	const arrows = settings.compatibilityNotes && row.verdict ? row.verdict : null;
	// What VoiceOver reads for the row in the app: what the web's row says in its text, with the
	// arrows in words. The summary is read even where the row has no room to show it.
	const spoken = [
		method ? spokenMethod(method) : `${row.operation.method} ${row.operation.path}`,
		row.operation.summary,
		removed ? "removed" : null,
		arrows?.breaksExistingClients ? words.breaks : null,
		arrows?.needsNewServer ? words.needs : null,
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
				{method ? (
					<MethodText method={method} removed={removed} />
				) : (
					<>
						<MethodBadge method={row.operation.method} />
						<PathText
							path={row.operation.path}
							removed={removed}
							className="shrink text-[length:13px]"
						/>
					</>
				)}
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
 * detail (S39). In a code interface a group is a service, with its kind when it has one (TS29).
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
							{group.kind ? (
								<Text className="font-mono font-medium text-[length:12.5px] text-text-accent">{`${group.kind} `}</Text>
							) : null}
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
