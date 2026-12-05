import { View } from "react-native";
import { plainText } from "@mdxserve/client/document/plain-text";
import type { Operation, OperationPart, Shape } from "@mdxserve/client/api-explorer/model";
import {
	hasBody,
	openResponse,
	responseRows,
	versionsDiffer,
	type ExplorerOperation,
} from "@mdxserve/client/api-explorer/operations";
import type { ShapeSide } from "@mdxserve/client/api-explorer/shape-lines";
import { useExplorer } from "./context";
import { Chip, Description, SectionTitle } from "./parts";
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
	const comparing = Boolean(current && previous);
	const responses = responseRows(row.key, current, previous, explorer);
	const rows: AccordionRow[] = responses.map((response) => {
		const { status, current: now, previous: then } = response;
		const body = now?.body ?? then?.body ?? null;
		return {
			key: status,
			label: status,
			detail: plainText((now ?? then)?.description ?? []) || null,
			dot: STATUS_DOTS[status[0] ?? ""] ?? "bg-text-subtle",
			mark: response.mark,
			viewer: hasBody(response)
				? (frame) => (
						<PartViewer
							{...frame}
							operation={row.key}
							comparing={comparing}
							part={{
								key: `response:${status}`,
								label: "Body",
								name: `${status} response body`,
								mediaType: body?.mediaType ?? "",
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
			title="Response"
			rows={rows}
			open={openResponse(responses, explorer.openResponses.get(row.key))}
			onOpen={(status) => explorer.onOpenResponse(row.key, status)}
		/>
	);
}

/**
 * An opened operation: its description, then Request (Parameters and Body) and Response (an
 * accordion of one row per status), each drawn by the shape viewer.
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
