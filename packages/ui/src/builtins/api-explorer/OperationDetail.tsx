import { useId, useRef, useState } from "react";
import { Text, View } from "react-native";
import type { LineMark } from "@mdxserve/client/api-explorer/lines";
import type { Operation, OperationPart, Shape } from "@mdxserve/client/api-explorer/model";
import {
	partDiffers,
	versionsDiffer,
	type ExplorerOperation,
} from "@mdxserve/client/api-explorer/operations";
import type { ShapeSide } from "@mdxserve/client/api-explorer/shape-lines";
import { Pressable } from "../../primitives/Pressable";
import { webProps } from "../../primitives/web-props";
import { useExplorer } from "./context";
import { Chip, Description, MARK_LABELS, MARK_SIGNS, MARK_TEXT, SectionTitle } from "./parts";
import { ShapeViewer } from "./ShapeViewer";

const STATUS_DOTS: Readonly<Record<string, string>> = {
	"2": "bg-status-ok-fg",
	"3": "bg-status-info-fg",
	"4": "bg-status-warn-fg",
	"5": "bg-status-danger-fg",
};

const TAB_MARKS: Readonly<Record<LineMark, string>> = {
	same: "",
	added: "bg-status-ok-bg text-status-ok-fg",
	removed: "bg-status-danger-bg text-status-danger-fg",
	changed: "bg-status-warn-bg text-status-warn-fg",
};

interface Part {
	key: OperationPart;
	label: string;
	/** For assistive technology, where two parts share a label ("Body"). */
	name: string;
	mediaType: string | null;
	before: Shape | null;
	after: Shape | null;
}

/** Both sides of one part, with the named shapes each side reads. */
function sidesOf(
	part: Pick<Part, "before" | "after">,
	spec: ShapeSide["shapes"],
	before: ShapeSide["shapes"],
) {
	return {
		before: part.before ? { shape: part.before, shapes: before } : null,
		after: part.after ? { shape: part.after, shapes: spec } : null,
	};
}

function PartViewer({
	operation,
	part,
	comparing,
}: {
	operation: string;
	part: Part;
	/** Whether both specs have the operation, so a part only one has was added or removed. */
	comparing: boolean;
}) {
	const explorer = useExplorer();
	const sides = sidesOf(part, explorer.spec.shapes, explorer.before?.shapes ?? {});
	return (
		<ShapeViewer
			label={part.label}
			name={part.name}
			mediaType={part.mediaType}
			{...sides}
			comparing={comparing}
			at={{ operation, part: part.key }}
			differences={explorer.differences}
			settings={explorer.settings}
			onSettingsChange={explorer.onSettingsChange}
		/>
	);
}

function Responses({
	row,
	current,
	previous,
}: {
	row: ExplorerOperation;
	current: Operation | null;
	previous: Operation | null;
}) {
	const explorer = useExplorer();
	const statuses = [
		...(current?.responses ?? []).map((response) => response.status),
		...(previous?.responses ?? [])
			.map((response) => response.status)
			.filter((status) => !current?.responses.some((response) => response.status === status)),
	];
	const [selected, setSelected] = useState(statuses[0] ?? "");
	const tabs = useRef(new Map<string, { focus(): void }>()).current;
	const panelId = useId();
	if (statuses.length === 0) return null;
	const active = statuses.includes(selected) ? selected : statuses[0]!;
	const comparing = Boolean(current && previous);

	const markOf = (status: string): LineMark => {
		const now = current?.responses.find((response) => response.status === status);
		const then = previous?.responses.find((response) => response.status === status);
		if (!comparing) return "same";
		if (!then) return "added";
		if (!now) return "removed";
		const key = `response:${status}` as const;
		return partDiffers(explorer.differences, row.key, key, [
			now.body ? { node: now.body.shape.root, shapes: explorer.spec.shapes } : null,
			then.body ? { node: then.body.shape.root, shapes: explorer.before?.shapes ?? {} } : null,
		])
			? "changed"
			: "same";
	};

	const now = current?.responses.find((response) => response.status === active) ?? null;
	const then = previous?.responses.find((response) => response.status === active) ?? null;
	const shown = now ?? then;

	return (
		<View className="gap-2">
			<SectionTitle>Response</SectionTitle>
			<View
				role="tablist"
				aria-label="Responses"
				className="flex-row flex-wrap gap-1.5"
				{...webProps({
					onKeyDown: (event: { key: string; preventDefault(): void }) => {
						const index = statuses.indexOf(active);
						const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
						if (!step) return;
						event.preventDefault();
						const next = statuses[(index + step + statuses.length) % statuses.length]!;
						setSelected(next);
						tabs.get(next)?.focus();
					},
				})}
			>
				{statuses.map((status) => {
					const isActive = status === active;
					const mark = markOf(status);
					return (
						<Pressable
							key={status}
							ref={
								((element: { focus(): void } | null) => {
									if (element) tabs.set(status, element);
									else tabs.delete(status);
								}) as never
							}
							role="tab"
							aria-selected={isActive}
							tabIndex={isActive ? 0 : -1}
							onPress={() => setSelected(status)}
							className={`h-[26px] flex-row items-center gap-1.5 rounded-md border px-2 ${
								isActive
									? "border-border-accent bg-surface-accent-soft"
									: "border-border-default web:hover:border-border-strong"
							}`}
							{...webProps({ "aria-controls": panelId })}
						>
							<View
								className={`h-[7px] w-[7px] rounded-full ${STATUS_DOTS[status[0] ?? ""] ?? "bg-text-subtle"}`}
							/>
							<Text
								className={`font-mono font-semibold web:leading-none text-[length:12px] ${
									isActive ? "text-text-heading" : "text-text-muted"
								}`}
							>
								{status}
							</Text>
							{mark !== "same" ? (
								<Text
									aria-label={MARK_LABELS[mark]}
									className={`h-[15px] w-[15px] rounded-full text-center font-mono font-bold leading-[15px] text-[length:11px] ${TAB_MARKS[mark]}`}
								>
									{MARK_SIGNS[mark]}
								</Text>
							) : null}
						</Pressable>
					);
				})}
			</View>
			<View nativeID={panelId} role="tabpanel" className="gap-2">
				{comparing && !now ? (
					<Text className="font-sans text-[length:var(--size-sm)]">
						<Text className={`font-mono font-medium ${MARK_TEXT.removed}`}>
							No longer answered.{" "}
						</Text>
					</Text>
				) : null}
				<Description nodes={shown?.description ?? null} className="text-text-body" />
				{now?.body || then?.body ? (
					<PartViewer
						operation={row.key}
						comparing={comparing}
						part={{
							key: `response:${active}`,
							label: "Body",
							name: "Response body",
							mediaType: (now?.body ?? then?.body)?.mediaType ?? "",
							before: comparing || !now ? (then?.body?.shape ?? null) : null,
							after: now?.body?.shape ?? null,
						}}
					/>
				) : null}
			</View>
		</View>
	);
}

/**
 * An opened operation: its description, then Request (Parameters and Body) and Response (one tab
 * per status), each drawn by the shape viewer.
 */
export function OperationDetail({ row, nativeID }: { row: ExplorerOperation; nativeID: string }) {
	const explorer = useExplorer();
	const status = row.verdict?.status ?? null;
	const current = status === "removed" ? null : row.operation;
	const previous = status === "added" ? null : row.previous;
	const comparing = Boolean(current && previous);
	const pick = (operation: Operation | null, part: "parameters" | "request"): Shape | null =>
		part === "parameters" ? (operation?.parameters ?? null) : (operation?.request?.shape ?? null);
	const shown = current ?? previous!;
	const told = versionsDiffer(explorer.spec, explorer.before);
	const parts: Part[] = [
		{ key: "parameters" as const, label: "Parameters", name: "Parameters", mediaType: null },
		{
			key: "request" as const,
			label: "Body",
			name: "Request body",
			mediaType: (current?.request ?? previous?.request)?.mediaType ?? null,
		},
	]
		.map((part) => ({
			...part,
			before: comparing || !current ? pick(previous, part.key) : null,
			after: pick(current, part.key),
		}))
		.filter((part) => part.before || part.after);

	return (
		<View nativeID={nativeID} className="gap-4 border-t border-border-subtle px-[18px] pt-3.5 pb-5">
			{status === "added" || status === "removed" || shown.deprecated ? (
				<View className="flex-row flex-wrap items-center gap-2">
					{status === "added" ? (
						<Chip>{`New in ${told ? explorer.spec.version : "this spec"}`}</Chip>
					) : null}
					{status === "removed" ? (
						<Chip>{`Only in ${told ? explorer.before?.version : "the before spec"}`}</Chip>
					) : null}
					{shown.deprecated ? <Chip tone="warn">deprecated</Chip> : null}
				</View>
			) : null}
			<Description nodes={shown.description} className="max-w-[62ch] text-text-body" />
			{parts.length > 0 ? (
				<View className="gap-2">
					<SectionTitle>Request</SectionTitle>
					{parts.map((part) => (
						<PartViewer key={part.key} operation={row.key} part={part} comparing={comparing} />
					))}
				</View>
			) : null}
			<Responses row={row} current={current} previous={previous} />
		</View>
	);
}
