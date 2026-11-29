import { isValidElement, useContext, useState, type ReactNode } from "react";
import { ScrollView, Text as NativeText, useWindowDimensions, View } from "react-native";
import type { InlineNode } from "@mdxserve/client/document/tree-types";
import { useDocumentBlockScope } from "../block-state/useBlockState";
import { blockStateKey, type BlockStateScope } from "../block-state/storage";
import { CellAlignContext } from "../data-table/cell-align";
import {
	cellMenuItems,
	CellMenuContext,
	headerMenuItems,
	unitName,
	type CellMenuAction,
} from "../data-table/cell-menu";
import { ALIGN, CELL_PADDING, columnWidths, fitColumnWidths, TABULAR } from "../data-table/layout";
import { autoUnit, columnAlignment, formatValue } from "../data-table/model";
import { TableNumbersContext, unitTestPlaces } from "../data-table/number-display";
import { validateTableProps, type DataTableViewProps } from "../data-table/props";
import {
	changeUnit,
	clearFilter,
	cycleSort,
	deriveTableView,
	filterSummary,
	hasFilter,
} from "../data-table/table-state";
import { useTableState } from "../data-table/useTableState";
import { FootnoteContext } from "../document/nodes";
import { visibleText } from "../document/visible-text";
import { useCopyText } from "../primitives/clipboard";
import { Pressable } from "../primitives/Pressable";
import { Text, type TextProps } from "../primitives/Text";

/** A header's label, unit and sort indicator sit in a row, placed as the column's text is. */
const JUSTIFY = { left: "justify-start", center: "justify-center", right: "justify-end" } as const;

/**
 * A cell's text, aligned as its column is. A renderer's node is not wrapped in a `Text`: it is a
 * `Text` or a `View` of its own (a Markdown cell's `CellText`), which reads its column's
 * alignment from `CellAlignContext`, so its inline runs, chips and links wrap together within
 * the column.
 */
function content(
	node: ReactNode,
	fallback: string,
	look: Omit<TextProps, "children" | "style" | "className">,
	align: keyof typeof ALIGN,
) {
	if (node !== undefined && node !== null && typeof node !== "string" && typeof node !== "number")
		return <CellAlignContext value={align}>{node}</CellAlignContext>;
	return (
		<Text {...look} className={`shrink ${ALIGN[align]}`} style={TABULAR}>
			{node ?? fallback}
		</Text>
	);
}

/**
 * The inline nodes a renderer's cell node draws, when it says (a Markdown cell's `CellText`
 * carries them as `block`): the cell menu reads its links from them, and they say the cell is
 * drawn as written.
 */
function cellNodes(node: ReactNode): InlineNode[] | null {
	if (!isValidElement<{ block?: unknown }>(node)) return null;
	const block = node.props.block;
	return Array.isArray(block) ? (block as InlineNode[]) : null;
}

/**
 * The app's `DataTable`: a grid of views that scrolls sideways inside the document, with the
 * header row on top. Tapping a header cycles its sort (ascending, descending, none), the chips
 * clear a sort or a filter, and the reader state is the web's (useTableState). Filters and
 * display units are set from the web's column menu for now; the app shows and clears them.
 */
export default function DataTable(props: DataTableViewProps) {
	const parsed = validateTableProps(props);
	const scope = useDocumentBlockScope({ kind: "table", version: 1, blockId: parsed.id });

	return (
		<TableGrid
			key={blockStateKey(scope)}
			{...parsed}
			renderCell={props.renderCell}
			renderHeader={props.renderHeader}
			tableProps={props.tableProps}
			persistState={props.persistState}
			scope={scope}
		/>
	);
}

function TableGrid({
	id,
	caption,
	columns,
	data,
	renderCell,
	renderHeader,
	tableProps,
	persistState = true,
	scope,
}: DataTableViewProps & { scope: BlockStateScope }) {
	const [state, setState] = useTableState(scope, columns, persistState);
	// The reader's Tables settings: how the numbers are rounded, the unit a column is shown in
	// when the reader has not picked one, and which units the menu offers.
	const numbers = useContext(TableNumbersContext);
	const places = unitTestPlaces(numbers);
	const { units, errors, rows, bounds, groups } = deriveTableView(columns, data, state, places);
	const natural = columnWidths(columns, data, units, numbers);
	const naturalTotal = natural.reduce((sum, width) => sum + width, 0);
	// The width the grid is shown in, once laid out. A table that may be narrower than that is
	// hidden until then, so its columns never visibly grow; a wider one never changes.
	const [viewport, setViewport] = useState<number | null>(null);
	const { width: windowWidth } = useWindowDimensions();
	const widths = fitColumnWidths(natural, viewport ?? 0);
	const total = widths.reduce((sum, width) => sum + width, 0);
	const measuring = viewport === null && naturalTotal < windowWidth;
	const scrolls = total > (viewport ?? windowWidth);
	const filteredColumns = columns.filter((column) => hasFilter(state.filters[column.key]));
	const sortedColumn = columns.find((column) => column.key === state.sort?.key);
	/** Every cell of a column, header included, has the column's width exactly. */
	const cellBox = (index: number) => ({ width: widths[index] });
	// The app's menu on a touch and hold; none on the web and in the tests. The table copies and
	// sorts; the app opens links and comments.
	const Menu = useContext(CellMenuContext);
	const footnotes = useContext(FootnoteContext);
	const copyText = useCopyText();
	const perform = (key: string, action: CellMenuAction) => {
		if (action.kind === "copy") void copyText?.(action.text).catch(() => {});
		else if (action.kind === "sort")
			setState((previous) => ({
				...previous,
				sort: action.descending === null ? undefined : { key, descending: action.descending },
			}));
		else if (action.kind === "unit") {
			// The reader's own unit, kept with the sort and filters on this device only; Automatic
			// stores "auto", as the web's column menu does.
			const column = columns.find((candidate) => candidate.key === key);
			if (column)
				setState((previous) =>
					changeUnit(previous, column, action.unit ?? "auto", data, units[key], places),
				);
		}
	};

	return (
		<View
			testID={`data-table-${id}`}
			className="my-6 overflow-hidden rounded-lg border border-border-default bg-surface-card"
		>
			<View className="flex-row flex-wrap items-center gap-3 p-4">
				<Text size="sm" weight="semibold" tone="heading">
					{caption ?? "Table"}
				</Text>
				<Text size="xs" tone="muted">
					{data.length} rows
				</Text>
			</View>
			{(sortedColumn || filteredColumns.length > 0) && (
				<View className="flex-row flex-wrap gap-2 px-4 pb-3">
					{sortedColumn && (
						<Pressable
							aria-label="Clear sorting"
							onPress={() => setState((previous) => ({ ...previous, sort: undefined }))}
							className="rounded-[5px] border border-border-subtle px-2 py-0.5"
						>
							<Text size="xs" tone="muted">
								{sortedColumn.label} {state.sort?.descending ? "↓" : "↑"} ×
							</Text>
						</Pressable>
					)}
					{filteredColumns.map((column) => (
						<Pressable
							key={column.key}
							aria-label={`Clear ${column.label} filter`}
							onPress={() => setState((previous) => clearFilter(previous, column.key))}
							className="rounded-[5px] border border-border-subtle px-2 py-0.5"
						>
							<Text size="xs" tone="muted">
								{column.label}: {filterSummary(column, state.filters[column.key])} ×
							</Text>
						</Pressable>
					))}
				</View>
			)}

			{/* One sideways scroller for the header and every row. It opens at the first column and
			    keeps out of the way of safe-area insets, so nothing shifts it on a folded display;
			    a table that fits does not scroll at all, so it never takes a horizontal swipe. */}
			<ScrollView
				horizontal={true}
				testID={`data-table-${id}-scroll`}
				scrollEnabled={scrolls}
				showsHorizontalScrollIndicator={scrolls}
				directionalLockEnabled={true}
				automaticallyAdjustContentInsets={false}
				contentInsetAdjustmentBehavior="never"
				contentOffset={{ x: 0, y: 0 }}
				onLayout={(event) => setViewport(Math.round(event.nativeEvent.layout.width))}
				style={measuring ? { opacity: 0 } : undefined}
			>
				<View
					nativeID={tableProps?.id}
					aria-label={caption ?? "Data table"}
					style={{ width: total }}
				>
					{columns.some((column) => column.group) && (
						<View className="flex-row border-b border-border-subtle">
							{groups.map((group) => {
								const indexes = group.columns.map((column) => columns.indexOf(column));
								return (
									<View
										key={group.columns[0].key}
										className="min-h-6 justify-center px-4"
										style={{ width: indexes.reduce((sum, index) => sum + widths[index], 0) }}
									>
										<Text size="xs" tone="muted" className="text-center">
											{group.label}
										</Text>
									</View>
								);
							})}
						</View>
					)}
					<View className="flex-row border-b border-border-subtle">
						{columns.map((column, index) => {
							const sorted = state.sort?.key === column.key;
							const direction = state.sort?.descending ? "descending" : "ascending";
							const indicator = `${sorted ? (state.sort?.descending ? "↓" : "↑") : ""}${hasFilter(state.filters[column.key]) ? " •" : ""}`;
							const headerNode = renderHeader?.(column.key);
							// What the header draws: a Markdown header's own inline nodes, else the label.
							const headerNodes = cellNodes(headerNode);
							const shown = headerNodes
								? visibleText(headerNodes, footnotes.numbers).trim()
								: column.label;
							const unitColumn = column.type === "time" || column.type === "bytes" ? column : null;
							const label = `${shown || column.label} column header${unitColumn && units[column.key] ? `, in ${unitName(unitColumn.type, units[column.key])}` : ""}${sorted ? `, sorted ${direction}` : ""}`;
							const header = (
								<Pressable
									key={column.key}
									testID={`data-table-${id}-header-${index}`}
									aria-label={label}
									onPress={() => setState((previous) => cycleSort(previous, column.key))}
									className={`min-h-11 flex-row items-end gap-1 px-4 py-2 ${JUSTIFY[columnAlignment(column)]}`}
									style={cellBox(index)}
								>
									{content(
										headerNode,
										column.label,
										{ size: "xs", tone: "muted" },
										columnAlignment(column),
									)}
									{units[column.key] ? (
										<Text size="xs" tone="subtle">
											· {units[column.key]}
										</Text>
									) : null}
									{indicator ? (
										<Text size="xs" tone="accent">
											{indicator}
										</Text>
									) : null}
								</Pressable>
							);
							if (!Menu) return header;
							const items = headerMenuItems(
								shown,
								sorted && state.sort ? { descending: state.sort.descending } : null,
								unitColumn
									? {
											type: unitColumn.type,
											picked:
												state.units[column.key] && state.units[column.key] !== "auto"
													? state.units[column.key]
													: null,
											automatic: autoUnit(
												unitColumn,
												data.map((row) => row[column.key] ?? null),
												places,
											),
										}
									: undefined,
							);
							return (
								<Menu
									key={column.key}
									header={{
										label,
										onActivate: () => setState((previous) => cycleSort(previous, column.key)),
									}}
									cell={{ table: id, row: null, column: index, written: headerNodes !== null }}
									items={items}
									onAction={(action) => perform(column.key, action)}
								>
									{header}
								</Menu>
							);
						})}
					</View>
					{rows.map(({ row, index }, rowIndex) => (
						<View
							key={index}
							testID={`data-table-${id}-row`}
							className={`flex-row ${rowIndex === rows.length - 1 ? "" : "border-b border-border-subtle"}`}
						>
							{columns.map((column, columnIndex) => {
								const value = row[column.key] ?? null;
								const limits = bounds[column.key];
								const span = limits ? limits[1] - limits[0] : 0;
								const inner = widths[columnIndex] - CELL_PADDING;
								const node = renderCell?.(index, column.key);
								const box = (
									<View
										key={column.key}
										testID={`data-table-${id}-cell-${rowIndex}-${columnIndex}`}
										className={`min-h-[49px] justify-center px-4 ${limits ? "pt-2.5 pb-3.5" : "py-2.5"}${Menu ? " grow" : ""}`}
										style={cellBox(columnIndex)}
									>
										{limits && typeof value === "number" && span > 0 ? (
											<View
												aria-hidden={true}
												pointerEvents="none"
												className="absolute bottom-2 h-0.5 rounded-xs bg-border-accent opacity-65"
												style={{
													left: 16 + (inner * (Math.min(0, value) - limits[0])) / span,
													width: (inner * Math.abs(value)) / span,
												}}
											/>
										) : null}
										{content(
											node,
											formatValue(value, column, units[column.key], numbers),
											{ size: "sm" },
											columnAlignment(column),
										)}
									</View>
								);
								if (!Menu) return box;
								const nodes = cellNodes(node);
								return (
									<Menu
										key={column.key}
										items={cellMenuItems({
											column,
											value,
											unit: units[column.key],
											nodes,
											text: typeof node === "string" ? node : undefined,
											footnotes: footnotes.numbers,
											display: numbers,
										})}
										cell={{ table: id, row: index, column: columnIndex, written: nodes !== null }}
										onAction={(action) => perform(column.key, action)}
									>
										{box}
									</Menu>
								);
							})}
						</View>
					))}
					{rows.length === 0 && (
						<View className="min-h-[49px] justify-center px-4 py-2.5">
							<Text size="sm">No matching rows. Adjust or reset filters.</Text>
						</View>
					)}
				</View>
			</ScrollView>
			<View className="flex-row flex-wrap justify-between gap-2 border-t border-border-subtle px-4 py-2.5">
				<Text size="xs" tone="muted">
					{rows.length} of {data.length} rows
				</Text>
				{columns.some((column) => column.bars) && (
					<Text size="xs" tone="muted">
						Lines compare within each column
					</Text>
				)}
			</View>
			{Object.keys(errors).length > 0 && (
				<View role="alert" className="p-2">
					<NativeText className="font-sans text-[length:var(--size-xs)] text-status-danger-fg">
						Invalid filter:{" "}
						{columns
							.filter((column) => errors[column.key])
							.map((column) => column.label)
							.join(", ")}
						. Open its column menu on the web to correct it.
					</NativeText>
				</View>
			)}
		</View>
	);
}
