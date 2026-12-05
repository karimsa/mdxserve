import { useMemo } from "react";
import { Text, View } from "react-native";
import { plainText } from "@mdxserve/client/document/plain-text";
import type { Operation, OperationPart, Shape } from "@mdxserve/client/api-explorer/model";
import {
	hasBody,
	openResponse,
	responseRows,
	versionsDiffer,
	type ExplorerOperation,
} from "@mdxserve/client/api-explorer/operations";
import { CODE_LANGUAGES } from "@mdxserve/client/api-explorer/settings";
import type { ShapeSide } from "@mdxserve/client/api-explorer/shape-lines";
import { methodRow, signature, signatureDiff } from "@mdxserve/client/api-explorer/signature";
import { typeSpellings } from "@mdxserve/client/api-explorer/types";
import { Icon } from "../../primitives/Icon";
import { CodeLines } from "./CodeLines";
import { useExplorer } from "./context";
import { Menu } from "./Menu";
import { Chip, Description, Eyebrow, SectionTitle } from "./parts";
import { ResponseAccordion, type AccordionRow } from "./ResponseAccordion";
import { ShapeViewer, type ShapeViewerProps } from "./ShapeViewer";

const STATUS_DOTS: Readonly<Record<string, string>> = {
	"2": "bg-status-ok-fg",
	"3": "bg-status-info-fg",
	"4": "bg-status-warn-fg",
	"5": "bg-status-danger-fg",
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
	header,
	inFrame,
}: {
	operation: string;
	part: Part;
	/** Whether both specs have the operation, so a part only one has was added or removed. */
	comparing: boolean;
} & Pick<ShapeViewerProps, "header" | "inFrame">) {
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
			header={header}
			inFrame={inFrame}
			typeLinks={explorer.typeLinks}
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
	const code = explorer.spec.interfaceType === "code";
	const comparing = Boolean(current && previous);
	const responses = responseRows(row.key, current, previous, explorer);
	// What "Returns" names: the result's type as the row says it, in the Code language (TS18).
	const shown = current ?? previous;
	const returned = shown
		? methodRow(
				shown,
				current ? explorer.spec : (explorer.before ?? explorer.spec),
				explorer.settings.language,
			).result || "nothing"
		: "nothing";
	const rows: AccordionRow[] = responses.map((response) => {
		const { status, current: now, previous: then } = response;
		const body = now?.body ?? then?.body ?? null;
		const success = status.startsWith("2");
		const description = plainText((now ?? then)?.description ?? []) || null;
		const label = code ? (success ? "Returns" : "Throws") : status;
		const detail = code
			? success && status === responses[0]?.status
				? returned
				: ((now ?? then)?.label ?? description)
			: description;
		return {
			key: status,
			label,
			detail,
			dot: code
				? success
					? STATUS_DOTS["2"]!
					: STATUS_DOTS["4"]!
				: (STATUS_DOTS[status[0] ?? ""] ?? "bg-text-subtle"),
			mark: response.mark,
			viewer: hasBody(response)
				? (frame) => (
						<PartViewer
							{...frame}
							operation={row.key}
							comparing={comparing}
							part={{
								key: `response:${status}`,
								label: code ? label : "Body",
								name: code ? `${label} ${detail ?? ""}`.trim() : `${status} response body`,
								// No media type in a code interface (TS34).
								mediaType: code ? null : (body?.mediaType ?? ""),
								before: comparing || !now ? (then?.body?.shape ?? null) : null,
								after: now?.body?.shape ?? null,
							}}
						/>
					)
				: null,
		};
	});
	return (
		<ResponseAccordion
			title={code ? "Result" : "Response"}
			rows={rows}
			open={openResponse(responses, explorer.openResponses.get(row.key))}
			onOpen={(status) => explorer.onOpenResponse(row.key, status)}
		/>
	);
}

/**
 * A method's signature in the reader's Code language, which the bar's menu changes (TS32); a
 * line diff of the before and current signatures when they differ (TS33). Type names are links
 * to the Types section, as in the Code view (TS28).
 */
function Signature({
	current,
	previous,
}: {
	current: Operation | null;
	previous: Operation | null;
}) {
	const explorer = useExplorer();
	const { spec, before, settings, onSettingsChange, typeLinks } = explorer;
	const language = settings.language;
	const lines = useMemo(() => {
		const now = current ? signature(current, spec, language) : null;
		const then = previous && before ? signature(previous, before, language) : null;
		if (now && then && now.join("\n") !== then.join("\n"))
			return { marked: true, lines: signatureDiff(then, now) };
		return {
			marked: false,
			lines: signatureDiff(null, now ?? then).map((line) => ({ ...line, mark: "same" as const })),
		};
	}, [current, previous, spec, before, language]);
	const links = useMemo(
		() => ({ spellings: typeSpellings(typeLinks.types, "code"), onOpen: typeLinks.onOpen }),
		[typeLinks],
	);
	const languageLabel = CODE_LANGUAGES.find((option) => option.value === language)?.label ?? "";
	return (
		<View className="rounded-lg border border-border-default native:overflow-hidden">
			<View className="min-h-9 flex-row items-center gap-2 rounded-t-[7px] border-b border-border-default bg-surface-sunken py-1 pr-1.5 pl-3">
				<Eyebrow>Signature</Eyebrow>
				<View className="ml-auto">
					<Menu
						label="Language"
						triggerLabel={`Language: ${languageLabel}`}
						items={CODE_LANGUAGES}
						value={language}
						onSelect={(value) => onSettingsChange({ language: value })}
						triggerClassName="group h-[26px] min-w-[26px] flex-row items-center justify-center gap-1 rounded-md px-1.5 web:hover:bg-surface-hover"
					>
						<Text className="font-sans font-semibold web:leading-none text-[length:11.5px] text-text-muted web:group-hover:text-text-heading">
							{languageLabel}
						</Text>
						<Icon name="chevron-down" size={12} className="text-text-subtle" />
					</Menu>
				</View>
			</View>
			<CodeLines
				lines={lines.lines}
				notes={false}
				marked={lines.marked}
				label={`Signature, ${languageLabel}`}
				links={links}
			/>
		</View>
	);
}

/**
 * A code interface's opened method (TS31): its description, its signature, "Input" with one
 * shape viewer for its parameters, and "Result" with the accordion of Returns and Throws rows.
 */
function MethodDetail({
	row,
	current,
	previous,
}: {
	row: ExplorerOperation;
	current: Operation | null;
	previous: Operation | null;
}) {
	const comparing = Boolean(current && previous);
	const input: Part = {
		key: "parameters",
		label: "Parameters",
		name: "Input",
		mediaType: null,
		before: comparing || !current ? (previous?.parameters ?? null) : null,
		after: current?.parameters ?? null,
	};
	return (
		<>
			<Signature current={current} previous={previous} />
			{input.before || input.after ? (
				<View className="gap-2">
					<SectionTitle>Input</SectionTitle>
					<PartViewer operation={row.key} part={input} comparing={comparing} />
				</View>
			) : null}
			<Responses row={row} current={current} previous={previous} />
		</>
	);
}

/**
 * An opened operation: its description, then Request (Parameters and Body) and Response (an
 * accordion of one row per status), each drawn by the shape viewer. A code interface's method
 * is drawn by `MethodDetail`.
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
			{explorer.spec.interfaceType === "code" ? (
				<MethodDetail row={row} current={current} previous={previous} />
			) : (
				<>
					{parts.length > 0 ? (
						<View className="gap-2">
							<SectionTitle>Request</SectionTitle>
							{parts.map((part) => (
								<PartViewer key={part.key} operation={row.key} part={part} comparing={comparing} />
							))}
						</View>
					) : null}
					<Responses row={row} current={current} previous={previous} />
				</>
			)}
		</View>
	);
}
