import { Text, View } from "react-native";
import type { Difference } from "@mdxserve/client/api-explorer/model";
import { versionsDiffer, type ExplorerOperation } from "@mdxserve/client/api-explorer/operations";
import {
	describeDifference,
	releaseNotes,
	type ReleaseNotesGroupKind,
} from "@mdxserve/client/api-explorer/release-notes";
import { Pressable } from "../../primitives/Pressable";
import { webProps } from "../../primitives/web-props";
import { useExplorer } from "./context";
import { DIRECTIONS, MARK_LABELS, MARK_SIGNS, MARK_TEXT, MethodBadge, PathText } from "./parts";

/** A chip naming an operation; pressing it opens the operation in the API explorer (S53). */
export function OperationChip({
	row,
	onJump,
	detail,
}: {
	row: ExplorerOperation;
	onJump(operation: string): void;
	/** Drawn after the path: where a type's "Used by" chip's operation uses the type (TS26). */
	detail?: string;
}) {
	return (
		<Pressable
			role="link"
			aria-label={`Open ${row.key}${detail ? ` (${detail})` : ""} in the API explorer`}
			onPress={() => onJump(row.key)}
			className="flex-row items-center gap-1.5 rounded-md border border-border-default py-[3px] pr-2 pl-[3px] web:hover:border-border-strong web:hover:bg-surface-hover"
		>
			<MethodBadge method={row.operation.method} small />
			<PathText
				path={row.operation.path}
				removed={row.verdict?.status === "removed"}
				className="text-[length:12px]"
			/>
			{detail ? (
				<Text className="font-mono font-medium leading-[1.3] text-[length:11.5px] text-text-subtle">
					{detail}
				</Text>
			) : null}
		</Pressable>
	);
}

/** A difference in one sentence: its mark, what, what happened, where. */
export function DifferenceText({ difference }: { difference: Difference }) {
	const { spec, before } = useExplorer();
	const sentence = describeDifference(difference, spec, before);
	return (
		<Text className="font-sans font-medium leading-[1.5] text-[length:var(--size-sm)] text-text-body">
			{sentence.subject ? (
				<Text className="font-mono font-semibold text-[length:13px] text-text-heading">
					{sentence.subject}
				</Text>
			) : null}
			{sentence.subject ? " " : ""}
			{sentence.text}
			{sentence.place ? (
				<Text className="font-normal text-[length:13px] text-text-subtle">{` ${sentence.place}`}</Text>
			) : null}
		</Text>
	);
}

const HEADINGS: Record<
	ReleaseNotesGroupKind,
	{
		arrow: string;
		tone: string;
		edge: string;
		title: string;
		sub(before: string, now: string): string;
	}
> = {
	breaks: {
		arrow: DIRECTIONS.breaks.arrow,
		tone: DIRECTIONS.breaks.tone,
		edge: "border-l-[3px] border-l-status-danger-fg",
		title: "Breaks existing clients",
		sub: (before, now) => `A client built for ${before} fails against ${now}.`,
	},
	needs: {
		arrow: DIRECTIONS.needs.arrow,
		tone: DIRECTIONS.needs.tone,
		edge: "border-l-[3px] border-l-status-info-fg",
		title: "Needs the new server",
		sub: (before, now) => `A client built for ${now} fails against a server still on ${before}.`,
	},
	none: {
		arrow: "·",
		tone: "text-text-subtle",
		edge: "",
		title: "No client impact",
		sub: () => "Deprecations, descriptions and other changes no client notices.",
	},
};

/**
 * Release notes (S50): the differences in three groups, by who they break, each with a chip
 * per operation it reaches. A named shape's difference is one entry (S33).
 */
export function ReleaseNotes({
	rows,
	onJump,
}: {
	rows: readonly ExplorerOperation[];
	onJump(operation: string): void;
}) {
	const { spec, before, differences } = useExplorer();
	const byKey = new Map(rows.map((row) => [row.key, row]));
	const groups = releaseNotes(differences, new Set(byKey.keys()));
	const told = versionsDiffer(spec, before);
	if (groups.length === 0)
		return (
			<Text className="px-[18px] py-5 font-sans text-[length:var(--size-sm)] text-text-muted">
				Nothing differs between the two specs.
			</Text>
		);
	return (
		<>
			{groups.map((group) => {
				const heading = HEADINGS[group.kind];
				return (
					<View
						key={group.kind}
						className={`border-b border-border-subtle px-[18px] pt-3.5 pb-1.5 ${heading.edge}`}
					>
						<View className="flex-row items-center gap-2">
							<Text className={`font-mono font-semibold ${heading.tone}`}>{heading.arrow}</Text>
							<Text
								className="font-sans font-bold leading-[1.3] text-[length:15px] text-text-heading"
								{...webProps({ role: "heading", "aria-level": 3 })}
							>
								{heading.title}
							</Text>
							<Text className="font-mono font-medium text-[length:12px] text-text-subtle">
								{group.differences.length}
							</Text>
						</View>
						<Text className="mt-0.5 mb-2 font-sans text-[length:13px] text-text-muted">
							{heading.sub(
								told ? (before?.version ?? "") : "the before spec",
								told ? spec.version : "this spec",
							)}
						</Text>
						<View role="list">
							{group.differences.map((difference) => (
								<View
									key={difference.id}
									role="listitem"
									className="flex-row gap-2.5 border-t border-border-subtle py-2"
								>
									<Text
										aria-label={MARK_LABELS[difference.kind]}
										className={`w-[1ch] font-mono font-bold leading-[1.5] text-[length:14px] ${MARK_TEXT[difference.kind]}`}
									>
										{MARK_SIGNS[difference.kind]}
									</Text>
									<View className="min-w-0 flex-1 gap-1.5">
										<DifferenceText difference={difference} />
										<View className="flex-row flex-wrap gap-1.5">
											{difference.reaches
												.map((key) => byKey.get(key))
												.filter((row) => row !== undefined)
												.map((row) => (
													<OperationChip key={row.key} row={row} onJump={onJump} />
												))}
										</View>
									</View>
								</View>
							))}
						</View>
					</View>
				);
			})}
		</>
	);
}
