import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Text, View } from "react-native";
import { z } from "zod";
import type { ApiExplorerResult } from "@mdxserve/client/api-explorer/model";
import {
	differenceCounts,
	differs,
	filterOperations,
	listOperations,
	tagChips,
} from "@mdxserve/client/api-explorer/operations";
import type { ApiExplorerSettings } from "@mdxserve/client/api-explorer/settings";
import { filterTypes, typeRows } from "@mdxserve/client/api-explorer/types";
import { wording } from "@mdxserve/client/api-explorer/wording";
import { useBlockState, useDocumentBlockScope } from "../block-state/useBlockState";
import { Icon } from "../primitives/Icon";
import { Pressable } from "../primitives/Pressable";
import { FadeRiseView } from "../primitives/motion";
import { webProps } from "../primitives/web-props";
import { CompatibilityChart } from "./api-explorer/CompatibilityChart";
import { ExplorerContext, type ExplorerData } from "./api-explorer/context";
import { ToggleChip } from "./api-explorer/controls";
import { Menu } from "./api-explorer/Menu";
import { DifferenceCounts } from "./api-explorer/DifferenceCounts";
import { OperationList, operationRowId } from "./api-explorer/OperationList";
import { Description } from "./api-explorer/parts";
import { ReleaseNotes } from "./api-explorer/ReleaseNotes";
import { revealElement } from "./api-explorer/reveal";
import { SearchField } from "./api-explorer/SearchField";
import { TypesSection, typeRowId } from "./api-explorer/TypesSection";

type ExplorerView = "explorer" | "notes" | "chart";

const VIEWS: ReadonlyArray<{ value: ExplorerView; label: string }> = [
	{ value: "explorer", label: "API explorer" },
	{ value: "notes", label: "Release notes" },
	{ value: "chart", label: "Compatibility chart" },
];

/** What a block keeps under its `id` (S56): the view, and "Changed only". */
const blockStateSchema = z.object({
	view: z.enum(["explorer", "notes", "chart"]),
	changedOnly: z.boolean(),
});
type BlockState = z.infer<typeof blockStateSchema>;
const initialBlockState = (): BlockState => ({ view: "explorer", changedOnly: true });

export interface ApiExplorerViewProps {
	/** The block's `id`, which its reader state is kept under. */
	id: string;
	/** `getApiExplorer`'s answer for the block. */
	data: Extract<ApiExplorerResult, { kind: "ok" }>;
	/** The four client settings, which the client keeps (S54). */
	settings: ApiExplorerSettings;
	onSettingsChange(change: Partial<ApiExplorerSettings>): void;
	/**
	 * Web only: where an open menu or card is mounted. The web client portals it to the page body
	 * (apps/web/src/builtins/ApiExplorer.tsx), since this package imports no react-dom, so nothing
	 * in the explorer can draw over it or clip it.
	 */
	portal?: (popover: ReactNode) => ReactNode;
	/**
	 * App only: scrolls the document to an operation's or a type's row, given its element, when a
	 * link opens it: from Release notes or the Compatibility chart (S53), a type's "Used by" chip
	 * (TS26) or a type's name (TS28). The web scrolls to the row's DOM id.
	 */
	reveal?: (row: unknown) => void;
	/**
	 * Opens the block's settings (its spec and before spec), where the client can edit the
	 * document: the header then has a pencil button at its top right. Absent, it has none.
	 */
	onOpenSettings?: () => void;
}

/** The pencil that opens the block's settings, at the top right of the card or of a message. */
function SettingsButton({ onPress }: { onPress(): void }) {
	return (
		<Pressable
			aria-label="Edit API explorer"
			onPress={onPress}
			className="-mt-1 -mr-1.5 h-7 w-7 shrink-0 items-center justify-center rounded-md web:transition-colors web:hover:bg-surface-hover"
			{...webProps({ title: "Edit API explorer", dataSet: { printHide: "" } })}
		>
			<Icon name="pencil" size={15} className="text-text-muted" />
		</Pressable>
	);
}

/**
 * `<ApiExplorer>`: a spec, read for review. With a before spec it also shows what changed and
 * whom it breaks, as the API explorer, as Release notes or as a Compatibility chart. It makes
 * no request of its own: the client gives it `getApiExplorer`'s answer (S34).
 */
export default function ApiExplorer({
	id,
	data,
	settings,
	onSettingsChange,
	portal,
	reveal,
	onOpenSettings,
}: ApiExplorerViewProps) {
	const { spec, before } = data;
	const comparing = before !== null;
	const code = spec.interfaceType === "code";
	const words = wording(spec.interfaceType);
	const scope = useDocumentBlockScope({ kind: "api-explorer", version: 1, blockId: id });
	const [state, setState] = useBlockState(scope, {
		schema: blockStateSchema,
		initialState: initialBlockState,
	});
	const view: ExplorerView = comparing ? state.view : "explorer";
	const changedOnly = comparing && state.changedOnly;

	const [text, setText] = useState("");
	const [tags, setTags] = useState<readonly string[]>([]);
	const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
	const [openTypes, setOpenTypes] = useState<ReadonlySet<string>>(new Set());
	/** The row to scroll to once it is drawn: its key in `registerRow` and its DOM id. */
	const [jumpTo, setJumpTo] = useState<{ key: string; domId: string } | null>(null);
	const [openResponses, setOpenResponses] = useState<ReadonlyMap<string, string | null>>(new Map());
	const onOpenResponse = useCallback((operation: string, status: string | null) => {
		setOpenResponses((previous) => new Map(previous).set(operation, status));
	}, []);
	const rowElements = useRef(new Map<string, unknown>()).current;
	const registerRow = useCallback(
		(operation: string, element: unknown) => {
			if (element) rowElements.set(operation, element);
			else rowElements.delete(operation);
		},
		[rowElements],
	);

	const rows = useMemo(
		() => listOperations(spec, before, data.operations),
		[spec, before, data.operations],
	);
	const types = useMemo(
		() => typeRows(spec, before, data.differences ?? []),
		[spec, before, data.differences],
	);
	const counts = useMemo(() => differenceCounts(data.operations ?? []), [data.operations]);

	/**
	 * Opens a type's row and scrolls to it, from its name in a Schema or Code view (TS28). A filter
	 * text or "Changed only" that hides the row is cleared first.
	 */
	const openType = useCallback(
		(name: string) => {
			const row = types.find((candidate) => candidate.name === name);
			if (!row) return;
			setText((previous) =>
				filterTypes([row], { text: previous, changedOnly: false }).length > 0 ? previous : "",
			);
			setState((previous) => ({
				view: "explorer",
				changedOnly: previous.changedOnly && row.mark !== "same",
			}));
			setOpenTypes((previous) => new Set(previous).add(name));
			setJumpTo({ key: `type:${name}`, domId: typeRowId(id, name) });
		},
		[types, id, setState],
	);
	const typeLinks = useMemo(
		() => ({ types: types.map((row) => row.name), onOpen: openType }),
		[types, openType],
	);
	const explorer: ExplorerData = useMemo(
		() => ({
			spec,
			before,
			differences: data.differences ?? [],
			settings,
			onSettingsChange,
			portal,
			registerRow,
			openResponses,
			onOpenResponse,
			typeLinks,
		}),
		[
			spec,
			before,
			data.differences,
			settings,
			onSettingsChange,
			portal,
			registerRow,
			openResponses,
			onOpenResponse,
			typeLinks,
		],
	);

	// "Changed only" leaves Release notes alone (S52) and the chart applies it itself.
	const shown = filterOperations(rows, {
		text,
		tags,
		changedOnly: changedOnly && view === "explorer",
	});
	const chips = tagChips(
		spec,
		before,
		filterOperations(rows, { text: "", tags: [], changedOnly: changedOnly && view !== "notes" }),
	);
	// Tags are an operation's: they leave the types alone (TS27).
	const shownTypes = filterTypes(types, { text, changedOnly: changedOnly && view === "explorer" });
	const unfiltered = filterOperations(rows, { text, tags, changedOnly: false });
	const unchangedHidden = unfiltered.filter((row) => !differs(row)).length;

	useEffect(() => {
		if (!jumpTo) return;
		if (reveal) reveal(rowElements.get(jumpTo.key));
		else revealElement(jumpTo.domId);
		setJumpTo(null);
	}, [jumpTo, reveal, rowElements]);

	/** Opens an operation in the API explorer and scrolls to it (S53). */
	function jump(operation: string) {
		const row = rows.find((candidate) => candidate.key === operation);
		if (!row) return;
		if (!filterOperations([row], { text, tags, changedOnly: false }).length) {
			setText("");
			setTags([]);
		}
		setState((previous) => ({
			view: "explorer",
			changedOnly: previous.changedOnly && differs(row),
		}));
		setOpen((previous) => new Set(previous).add(operation));
		setJumpTo({ key: operation, domId: operationRowId(id, operation) });
	}

	function toggleType(name: string) {
		setOpenTypes((previous) => {
			const next = new Set(previous);
			if (next.has(name)) next.delete(name);
			else next.add(name);
			return next;
		});
	}

	function toggleOperation(operation: string) {
		setOpen((previous) => {
			const next = new Set(previous);
			if (next.has(operation)) next.delete(operation);
			else next.add(operation);
			return next;
		});
	}

	const empty = (() => {
		if (shown.length > 0 || shownTypes.length > 0 || view !== "explorer") return null;
		const groups = code ? "services" : "tags";
		if (text.trim())
			return `No ${words.operation}${types.length > 0 ? " or type" : ""} matches “${text.trim()}”.`;
		if (tags.length > 0)
			return changedOnly
				? `No ${words.operation} with the chosen ${groups} differs between the two specs.`
				: `No ${words.operation} has the chosen ${groups}.`;
		if (changedOnly) return "Nothing differs between the two specs.";
		return `This spec has no ${words.operations}.`;
	})();

	return (
		<ExplorerContext value={explorer}>
			<View className="not-prose web:block" {...webProps({ dataSet: { apiExplorer: id } })}>
				{comparing ? (
					<View className="mb-2 flex-row items-center justify-start gap-2">
						<Text className="font-sans font-semibold text-[length:13px] text-text-muted">
							View as
						</Text>
						<Menu
							label="View as"
							align="left"
							items={VIEWS}
							value={view}
							onSelect={(value) => setState((previous) => ({ ...previous, view: value }))}
							triggerClassName="h-[30px] flex-row items-center gap-2 rounded-[7px] border border-border-default bg-surface-card pr-2 pl-2.5 web:hover:border-border-strong"
						>
							<Text className="font-sans font-semibold text-[length:13px] text-text-heading">
								{VIEWS.find((option) => option.value === view)!.label}
							</Text>
							<Icon name="chevron-down" size={13} className="text-text-subtle" />
						</Menu>
					</View>
				) : null}
				<FadeRiseView
					role="region"
					aria-label={`${spec.title} reference`}
					className="rounded-[10px] border border-border-default bg-surface-card shadow-xs"
				>
					<View className="gap-1.5 px-[18px] pt-4 pb-3">
						<View className="flex-row items-start gap-3">
							<View className="min-w-0 flex-1 flex-row flex-wrap items-center gap-x-3 gap-y-1.5">
								<Text
									className="font-sans font-bold leading-[1.3] tracking-[-0.012em] text-[length:17px] text-text-heading"
									{...webProps({ role: "heading", "aria-level": 3 })}
								>
									{spec.title}
								</Text>
								<Text className="rounded-full bg-surface-hover px-[7px] py-[3px] font-mono font-semibold leading-[1.2] text-[length:11px] text-text-muted">
									{spec.version}
								</Text>
								{comparing ? (
									<DifferenceCounts counts={counts} beforeLabel={data.beforeLabel} />
								) : null}
							</View>
							{onOpenSettings ? <SettingsButton onPress={onOpenSettings} /> : null}
						</View>
						<Description nodes={spec.description} className="text-[length:14px]" />
					</View>
					<View className="gap-2 border-y border-border-default bg-surface-sunken px-[18px] py-2.5">
						<View className="flex-row items-center gap-2 rounded-lg border border-border-default bg-surface-card px-2.5 web:focus-within:border-border-accent web:focus-within:shadow-focus">
							<Icon name="search" size={15} className="text-text-subtle" />
							<SearchField
								value={text}
								onChange={setText}
								placeholder={
									code
										? "Filter by method, service, summary or type"
										: "Filter by path, method, summary or type"
								}
								label={`Filter ${words.operations} and types`}
							/>
						</View>
						<View className="flex-row flex-wrap items-center gap-x-3 gap-y-2">
							<View
								role="group"
								aria-label={code ? "Limit to services" : "Limit to tags"}
								className="min-w-0 flex-1 flex-row flex-wrap gap-1.5"
							>
								{chips.map((chip) => {
									const pressed = tags.includes(chip.name);
									return (
										<ToggleChip
											key={chip.name}
											pressed={pressed}
											onPress={() =>
												setTags((previous) =>
													pressed
														? previous.filter((tag) => tag !== chip.name)
														: [...previous, chip.name],
												)
											}
										>
											<Text
												className={`font-sans font-semibold web:leading-none text-[length:12.5px] ${pressed ? "text-text-heading" : "text-text-muted"}`}
											>
												{chip.name}
											</Text>
											<Text className="font-mono font-medium web:leading-none text-[length:11px] text-text-subtle">
												{chip.count}
											</Text>
										</ToggleChip>
									);
								})}
							</View>
							{comparing && view !== "notes" ? (
								<ToggleChip
									pressed={changedOnly}
									onPress={() =>
										setState((previous) => ({ ...previous, changedOnly: !previous.changedOnly }))
									}
								>
									<Icon
										name="diff"
										size={14}
										className={changedOnly ? "text-text-heading" : "text-text-muted"}
									/>
									<Text
										className={`font-sans font-semibold web:leading-none text-[length:12.5px] ${changedOnly ? "text-text-heading" : "text-text-muted"}`}
									>
										Changed only
									</Text>
								</ToggleChip>
							) : null}
						</View>
					</View>
					<View className="overflow-hidden rounded-b-[10px] pb-1">
						{view === "notes" ? (
							<ReleaseNotes rows={unfiltered} onJump={jump} />
						) : view === "chart" ? (
							<CompatibilityChart rows={unfiltered} changedOnly={changedOnly} onJump={jump} />
						) : empty ? (
							<Text className="px-[18px] py-5 font-sans text-[length:var(--size-sm)] text-text-muted">
								{empty}
							</Text>
						) : (
							<>
								<OperationList blockId={id} rows={shown} open={open} onToggle={toggleOperation} />
								<TypesSection
									blockId={id}
									rows={shownTypes}
									open={openTypes}
									onToggle={toggleType}
									operations={rows}
									onJump={jump}
								/>
							</>
						)}
						{view === "explorer" && changedOnly && unchangedHidden > 0 && !text.trim() ? (
							<Text className="border-t border-border-subtle px-[18px] py-2.5 font-sans text-[length:13px] text-text-subtle">
								{`${unchangedHidden} unchanged ${unchangedHidden === 1 ? `${words.operation} is` : `${words.operations} are`} hidden.`}
							</Text>
						) : null}
					</View>
				</FadeRiseView>
			</View>
		</ExplorerContext>
	);
}

/** What the block shows in place of the explorer: while it loads, or why it cannot. */
export function ApiExplorerMessage({
	title,
	message,
	tone = "neutral",
	onOpenSettings,
}: {
	title: string;
	message: string;
	tone?: "neutral" | "danger";
	/** Opens the block's settings, as on the explorer itself: a wrong spec path is fixed there. */
	onOpenSettings?: () => void;
}) {
	return (
		<View
			role={tone === "danger" ? "alert" : undefined}
			className={`not-prose flex-row items-start gap-3 rounded-[10px] border px-[18px] py-4 ${
				tone === "danger"
					? "border-status-danger-fg/22 bg-status-danger-bg"
					: "border-border-default bg-surface-card"
			}`}
			{...webProps({ dataSet: { apiExplorer: "" } })}
		>
			<View className="min-w-0 flex-1 gap-1">
				<Text
					className={`font-sans font-bold text-[length:15px] ${tone === "danger" ? "text-status-danger-fg" : "text-text-heading"}`}
				>
					{title}
				</Text>
				<Text className="font-sans text-[length:var(--size-sm)] text-text-body">{message}</Text>
			</View>
			{onOpenSettings ? <SettingsButton onPress={onOpenSettings} /> : null}
		</View>
	);
}
