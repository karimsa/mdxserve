import { useState } from "react";
import { Text, View } from "react-native";
import {
	chartRows,
	worksBothWays,
	type ChartRow,
	type PairingVerdict,
} from "@mdxserve/client/api-explorer/compatibility-chart";
import { versionsDiffer, type ExplorerOperation } from "@mdxserve/client/api-explorer/operations";
import { Pressable } from "../../primitives/Pressable";
import { useExplorer, useWording } from "./context";
import { Disclosure, OperationName } from "./parts";
import { DifferenceText, OperationChip } from "./ReleaseNotes";

const VERDICTS = {
	works: {
		text: "Works",
		cell: "",
		dot: "bg-status-ok-fg opacity-60",
		tone: "font-medium text-text-subtle",
	},
	"never-called": {
		text: "Never calls it",
		cell: "",
		dot: "border-[1.5px] border-border-strong",
		tone: "font-normal text-text-subtle",
	},
	breaks: {
		text: "Breaks",
		cell: "bg-status-danger-bg/60",
		dot: "rounded-[2px] bg-status-danger-fg",
		tone: "font-semibold text-status-danger-fg",
	},
} as const;

function VerdictCell({ verdict, label }: { verdict: PairingVerdict; label: string }) {
	const look = VERDICTS[verdict.kind];
	const count =
		verdict.kind === "breaks" && verdict.reasons.length > 0 ? ` · ${verdict.reasons.length}` : "";
	return (
		<View
			aria-label={`${label}: ${look.text}`}
			className={`w-[28%] flex-row items-center gap-2 border-l border-border-subtle px-3 py-2 max-sm:w-1/2 ${look.cell}`}
		>
			<View className={`h-2 w-2 rounded-full ${look.dot}`} />
			<Text
				className={`font-sans leading-[1.3] text-[length:13px] ${look.tone}`}
			>{`${look.text}${count}`}</Text>
		</View>
	);
}

/** One cell of the 2×2: a pairing of client and server and what it comes to. */
function PairingCell({
	title,
	sub,
	broken,
	total,
	fixed,
}: {
	title: string;
	sub: string;
	broken: number;
	total: number;
	fixed?: boolean;
}) {
	const bad = !fixed && broken > 0;
	return (
		<View
			className={`min-w-0 flex-1 justify-center gap-px rounded-[9px] border px-3.5 py-3 max-sm:px-2.5 max-sm:py-2 ${
				fixed
					? "border-dashed border-border-default bg-surface-sunken"
					: bad
						? "border-status-danger-fg/30 bg-status-danger-bg/55"
						: "border-border-default"
			}`}
		>
			<Text
				className={`font-sans leading-[1.3] text-[length:15px] ${
					fixed
						? "font-semibold text-text-subtle"
						: bad
							? "font-bold text-status-danger-fg"
							: "font-bold text-status-ok-fg"
				}`}
			>
				{bad ? `${broken} of ${total} break` : "Works"}
			</Text>
			<Text
				className={`font-sans text-[length:13px] ${fixed ? "font-medium text-text-muted" : "font-semibold text-text-body"}`}
			>
				{title}
			</Text>
			<Text className="font-sans text-[length:12.5px] text-text-subtle max-sm:hidden">{sub}</Text>
		</View>
	);
}

function ChartRowView({
	chart,
	open,
	onToggle,
	onJump,
}: {
	chart: ChartRow;
	open: boolean;
	onToggle(): void;
	onJump(operation: string): void;
}) {
	const { before, spec } = useExplorer();
	const words = useWording();
	const reasons = (verdict: PairingVerdict) => (verdict.kind === "breaks" ? verdict.reasons : []);
	const told = versionsDiffer(spec, before);
	const was = told ? (before?.version ?? "") : "old";
	const now = told ? spec.version : "new";
	const server = words.server.toLowerCase();
	const why = (
		[
			[`${words.client} ${was} against ${server} ${now}`, chart.oldClientNewServer],
			[`${words.client} ${now} against ${server} ${was}`, chart.newClientOldServer],
		] as const
	).filter(([, verdict]) => reasons(verdict).length > 0);
	return (
		<View className="border-t border-border-subtle">
			<Pressable
				aria-expanded={open}
				onPress={onToggle}
				className={`flex-row flex-wrap items-stretch web:hover:bg-surface-hover ${open ? "bg-surface-sunken" : ""}`}
			>
				<View className="min-w-0 flex-1 flex-row items-center gap-2 py-2 pr-2 pl-[18px] max-sm:basis-full max-sm:border-b max-sm:border-border-subtle">
					<Disclosure open={open} size={12} />
					<OperationName
						operation={chart.row.operation}
						removed={chart.row.verdict?.status === "removed"}
						small
						className="shrink text-[length:13px]"
					/>
				</View>
				<VerdictCell
					verdict={chart.oldClientNewServer}
					label={`Old ${words.client.toLowerCase()}, new ${server}`}
				/>
				<VerdictCell
					verdict={chart.newClientOldServer}
					label={`New ${words.client.toLowerCase()}, old ${server}`}
				/>
			</Pressable>
			{open ? (
				<View className="gap-2 bg-surface-sunken px-[18px] pt-1 pb-3">
					<View className="flex-row flex-wrap items-center gap-2">
						<OperationChip row={chart.row} onJump={onJump} />
						<Text className="font-sans text-[length:13px] text-text-muted">
							{chart.row.operation.summary ?? ""}
						</Text>
					</View>
					{why.length === 0 ? (
						<Text className="font-sans text-[length:13px] text-text-subtle">
							{chart.row.verdict?.status === "same"
								? "Nothing it depends on differs."
								: words.noFailure}
						</Text>
					) : (
						why.map(([title, verdict]) => (
							<View key={title} className="gap-1">
								<Text className="font-mono font-semibold uppercase tracking-[0.06em] text-[length:11px] text-text-subtle">
									{title}
								</Text>
								{reasons(verdict).map((difference) => (
									<DifferenceText key={difference.id} difference={difference} />
								))}
							</View>
						))
					)}
					{chart.harmless.length > 0 ? (
						<View className="gap-1">
							<Text className="font-mono font-semibold uppercase tracking-[0.06em] text-[length:11px] text-text-subtle">
								Also differs
							</Text>
							{chart.harmless.map((difference) => (
								<DifferenceText key={difference.id} difference={difference} />
							))}
						</View>
					) : null}
				</View>
			) : null}
		</View>
	);
}

/**
 * The Compatibility chart (S51): the four pairings of old and new client with old and new
 * server, then a verdict per operation in the two pairings that mix them. "Changed only" hides
 * the operations that work in both (S52); a row opens to the differences behind a failure and
 * links to its operation (S53).
 */
export function CompatibilityChart({
	rows,
	changedOnly,
	onJump,
}: {
	rows: readonly ExplorerOperation[];
	changedOnly: boolean;
	onJump(operation: string): void;
}) {
	const { spec, before, differences } = useExplorer();
	const words = useWording();
	const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
	const all = chartRows(rows, differences);
	const shown = changedOnly ? all.filter((chart) => !worksBothWays(chart)) : all;
	const broken = (pick: (chart: ChartRow) => PairingVerdict) =>
		all.filter((chart) => pick(chart).kind === "breaks").length;
	// One version on both specs names neither: the two are "old" and "new".
	const told = versionsDiffer(spec, before);
	const was = told ? (before?.version ?? "") : "old";
	const now = told ? spec.version : "new";
	const server = words.server.toLowerCase();
	const columnHead = "font-mono font-semibold text-center text-[length:11.5px] text-text-subtle";

	return (
		<View>
			<View className="gap-2 px-[18px] pt-4 pb-3.5 max-sm:px-3">
				<View className="flex-row gap-2">
					<View className="w-[9ch]" />
					<Text className={`flex-1 ${columnHead}`}>{`${words.server} ${was}`}</Text>
					<Text className={`flex-1 ${columnHead}`}>{`${words.server} ${now}`}</Text>
				</View>
				<View className="flex-row items-stretch gap-2">
					<Text className="w-[9ch] self-center font-mono font-semibold text-[length:11.5px] text-text-subtle">{`${words.client} ${was}`}</Text>
					<PairingCell
						title="Today"
						sub="both on the before spec"
						broken={0}
						total={all.length}
						fixed
					/>
					<PairingCell
						title={words.serverFirst}
						sub={words.serverFirstSub}
						broken={broken((chart) => chart.oldClientNewServer)}
						total={all.length}
					/>
				</View>
				<View className="flex-row items-stretch gap-2">
					<Text className="w-[9ch] self-center font-mono font-semibold text-[length:11.5px] text-text-subtle">{`${words.client} ${now}`}</Text>
					<PairingCell
						title={words.clientsFirst}
						sub={words.clientsFirstSub}
						broken={broken((chart) => chart.newClientOldServer)}
						total={all.length}
					/>
					<PairingCell
						title="Once both ship"
						sub="both on this spec"
						broken={0}
						total={all.length}
						fixed
					/>
				</View>
			</View>
			<View className="flex-row border-y border-border-default bg-surface-sunken">
				<Text className="min-w-0 flex-1 py-2 pl-[18px] font-mono font-semibold uppercase tracking-[0.06em] text-[length:11px] text-text-subtle max-sm:hidden">
					{words.operation}
				</Text>
				<Text className="w-[28%] px-3 py-2 font-mono font-semibold uppercase tracking-[0.06em] text-[length:11px] text-text-subtle max-sm:w-1/2 max-sm:pl-[18px]">
					{`${words.client} ${was} · ${server} ${now}`}
				</Text>
				<Text className="w-[28%] px-3 py-2 font-mono font-semibold uppercase tracking-[0.06em] text-[length:11px] text-text-subtle max-sm:w-1/2">
					{`${words.client} ${now} · ${server} ${was}`}
				</Text>
			</View>
			{shown.length === 0 ? (
				<Text className="px-[18px] py-5 font-sans text-[length:var(--size-sm)] text-text-muted">
					{words.allWork}
				</Text>
			) : (
				shown.map((chart) => (
					<ChartRowView
						key={chart.row.key}
						chart={chart}
						open={open.has(chart.row.key)}
						onToggle={() =>
							setOpen((previous) => {
								const next = new Set(previous);
								if (next.has(chart.row.key)) next.delete(chart.row.key);
								else next.add(chart.row.key);
								return next;
							})
						}
						onJump={onJump}
					/>
				))
			)}
		</View>
	);
}
