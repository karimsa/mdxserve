import { useId, useMemo, type ReactNode } from "react";
import { Text, View } from "react-native";
import type { Difference, DifferenceAt } from "@mdxserve/client/api-explorer/model";
import { schemaRows } from "@mdxserve/client/api-explorer/schema-tree";
import {
	CODE_LANGUAGES,
	SHAPE_VIEWS,
	SPEC_SIDES,
	type ApiExplorerSettings,
	type SpecSide,
} from "@mdxserve/client/api-explorer/settings";
import { shapeLines, type ShapeSide } from "@mdxserve/client/api-explorer/shape-lines";
import { typeSpellings } from "@mdxserve/client/api-explorer/types";
import { Icon } from "../../primitives/Icon";
import { CodeLines } from "./CodeLines";
import { Segmented, Switch } from "./controls";
import { Menu } from "./Menu";
import { Chip, Eyebrow, type TypeLinks } from "./parts";
import { SchemaTree } from "./SchemaTree";

/** JSON, which a label leaves unsaid (S42). */
function isJson(mediaType: string): boolean {
	const essence = mediaType.split(";")[0]!.trim().toLowerCase();
	return essence === "application/json" || essence.endsWith("+json");
}

export interface ShapeViewerProps {
	/** What the bar says: "Parameters", "Body". */
	label: string;
	/** What assistive technology calls the shape when the label alone is not enough: "Request body". */
	name?: string;
	mediaType: string | null;
	/** The before spec's shape; null when it has none, or there is no before spec. */
	before: ShapeSide | null;
	/** The spec's shape; null for a removed operation or part. */
	after: ShapeSide | null;
	/**
	 * Whether both specs have the operation. Then a shape only one of them has is a part the
	 * spec added or removed, and it is drawn marked so.
	 */
	comparing: boolean;
	at: DifferenceAt;
	differences: readonly Difference[];
	settings: ApiExplorerSettings;
	onSettingsChange(change: Partial<ApiExplorerSettings>): void;
	/** Drawn in the bar in place of the label: an accordion row's own header (TS22). */
	header?: ReactNode;
	/**
	 * Set when the viewer is a row of an accordion, which draws the frame around every row: it
	 * then has no border of its own, and rounds only the corners it shares with the frame.
	 */
	inFrame?: FramePlace;
	/** The declared types whose names are links in the Schema and Code views (TS28). */
	typeLinks?: TypeLinks;
}

/** Where a row sits in a frame of rows: which of the frame's rounded corners it reaches. */
export interface FramePlace {
	first: boolean;
	last: boolean;
}

/** The classes of a shape's bar, which an accordion's closed row draws too. */
export function shapeBarClass(place: FramePlace): string {
	return `min-h-9 flex-row flex-wrap items-center gap-x-2 gap-y-1.5 bg-surface-sunken py-1 pr-1.5 pl-3 ${
		place.first ? "rounded-t-[7px]" : ""
	} ${place.last ? "rounded-b-[7px]" : ""}`;
}

/**
 * The one viewer for parameters, a request body and a response body (S40): a bar with the
 * label, Previous / Diff / Current when both specs have the shape and the cog's menu of Schema,
 * Example and Code (S41); the chosen view; and a footer with the "Compatibility notes" switch
 * and, in Code, the language menu (S43).
 */
export function ShapeViewer({
	label,
	name = label,
	mediaType,
	before,
	after,
	comparing,
	at,
	differences,
	settings,
	onSettingsChange,
	header,
	inFrame,
	typeLinks,
}: ShapeViewerProps) {
	const both = Boolean(before && after);
	const oneSided = comparing && !both;
	const side: SpecSide = both ? settings.side : after ? "current" : "previous";
	const marked = (both && side === "diff") || oneSided;
	const notes = settings.compatibilityNotes;
	const view = settings.shapeView;

	const content = useMemo(() => {
		if (view === "schema") {
			const shown =
				side === "diff" || oneSided
					? { before, after, comparing: oneSided }
					: { before: null, after: side === "previous" ? before : after };
			return { kind: "schema" as const, rows: schemaRows({ ...shown, at, differences }) };
		}
		const input = { before, after, at, differences, view, language: settings.language, side };
		return { kind: "lines" as const, lines: shapeLines({ ...input, comparing: oneSided }) };
	}, [view, side, oneSided, before, after, at, differences, settings.language]);

	// The Example view shows values, not types: its names are never links.
	const links = useMemo(
		() =>
			typeLinks && view !== "example"
				? { spellings: typeSpellings(typeLinks.types, view), onOpen: typeLinks.onOpen }
				: null,
		[typeLinks, view],
	);

	const languageLabel =
		CODE_LANGUAGES.find((language) => language.value === settings.language)?.label ?? "";
	const footer = both || view === "code";
	const panelId = useId();
	const first = !inFrame || inFrame.first;
	const last = !inFrame || inFrame.last;

	return (
		<View
			className={inFrame ? "" : "rounded-lg border border-border-default native:overflow-hidden"}
		>
			<View className={`${shapeBarClass({ first, last: false })} border-b border-border-default`}>
				{header ?? <Eyebrow>{label}</Eyebrow>}
				{mediaType && !isJson(mediaType) ? <Chip>{mediaType}</Chip> : null}
				<View className="ml-auto flex-row items-center gap-1.5">
					{both ? (
						<Segmented
							label="Which spec"
							options={SPEC_SIDES}
							value={settings.side}
							onSelect={(value) => onSettingsChange({ side: value })}
							controls={panelId}
						/>
					) : null}
					<Menu
						label="Show as"
						items={SHAPE_VIEWS}
						value={view}
						onSelect={(value) => onSettingsChange({ shapeView: value })}
						triggerClassName="h-7 w-7 items-center justify-center rounded-md web:hover:bg-surface-hover"
					>
						<Icon name="settings" size={15} className="text-text-muted" />
					</Menu>
				</View>
			</View>
			<View
				nativeID={panelId}
				role={both ? "tabpanel" : undefined}
				aria-label={
					both ? `${name}, ${SPEC_SIDES.find((option) => option.value === side)?.label}` : undefined
				}
				className={`overflow-hidden ${footer || !last ? "" : "rounded-b-[7px]"}`}
			>
				{content.kind === "schema" ? (
					<SchemaTree rows={content.rows} notes={notes} links={links} />
				) : (
					<CodeLines
						lines={content.lines}
						notes={notes}
						marked={marked}
						label={`${name}, ${view}`}
						links={links}
					/>
				)}
			</View>
			{footer ? (
				<View
					className={`min-h-[34px] flex-row items-center gap-2 border-t border-border-default bg-surface-sunken py-1 pr-1.5 pl-2.5 ${last ? "rounded-b-[7px]" : ""}`}
				>
					{both ? (
						<Switch
							label="Compatibility notes"
							checked={notes}
							onChange={(checked) => onSettingsChange({ compatibilityNotes: checked })}
						/>
					) : null}
					{view === "code" ? (
						<View className="ml-auto">
							<Menu
								label="Language"
								triggerLabel={`Language: ${languageLabel}`}
								items={CODE_LANGUAGES}
								value={settings.language}
								onSelect={(value) => onSettingsChange({ language: value })}
								triggerClassName="group h-[26px] min-w-[26px] flex-row items-center justify-center gap-1 rounded-md px-1.5 web:hover:bg-surface-hover"
								above
							>
								{/* Below `md`, the reader's phone layout, the trigger is the code icon alone. */}
								<Icon
									name="code"
									size={15}
									className="text-text-muted md:hidden web:group-hover:text-text-heading"
								/>
								<Text className="font-sans font-semibold web:leading-none text-[length:11.5px] text-text-muted max-md:hidden web:group-hover:text-text-heading">
									{languageLabel}
								</Text>
								<Icon name="chevron-down" size={12} className="text-text-subtle max-md:hidden" />
							</Menu>
						</View>
					) : null}
				</View>
			) : null}
		</View>
	);
}
