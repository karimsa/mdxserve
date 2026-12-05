import { router, Stack } from "expo-router";
import { useEffect } from "react";
import { Platform, Pressable, ScrollView, View } from "react-native";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import { useResolveClassNames } from "uniwind";
import { Text } from "@mdxserve/ui/primitives/Text";
import { useSheetGlass } from "../glass-sheet";
import { SheetGrabber } from "../sheet-grabber";
import { useContentsView, useContentsViews, type TocLine } from "./contents";

/** The space between a row's text and the sheet's edges, inside the safe area. */
const GUTTER = 16;
/** How far each level of the table of contents is indented. */
const INDENT = 16;

function close() {
	if (router.canGoBack()) router.back();
}

/** What VoiceOver reads for a row: its text, then whether it is a tab or a heading's level. */
function lineLabel(line: TocLine): string {
	if (line.kind === "tab") return `${line.label}, tab`;
	return line.level === null ? line.label : `${line.label}, heading level ${line.level}`;
}

/**
 * The open document's headings and tabs (app/contents.tsx), in a sheet under the system's own
 * navigation bar: its title, "Contents", comes from the route's options. With Liquid Glass the
 * bar and the list paint nothing, so the sheet is the system's see-through material, as the
 * comments sheet is; without it both are in the page colour. The bar has no item: a swipe down closes the sheet, as does VoiceOver's escape
 * gesture, and choosing a line closes it and reveals the line in the document, selecting the
 * tabs on the way.
 *
 * Android draws no bar on a sheet (react-native-screens gives a form sheet no app bar there), so
 * on Android the list starts with the title instead.
 *
 * The sheet has a safe area provider of its own, so the insets are the sheet's and not the
 * window's: the rows stay clear of a folded display's vertical bar where the sheet meets it,
 * and take none where the sheet sits inside the window. The list clears the bar and the home
 * indicator through the scroll view's own inset adjustment.
 */
export function ContentsScreen({ viewKey }: { viewKey: string }) {
	const views = useContentsViews();
	const view = useContentsView(viewKey);
	useEffect(() => () => views.close(viewKey), [views, viewKey]);
	const barColour = useResolveClassNames("bg-surface-page").backgroundColor;
	const glass = useSheetGlass();
	return (
		<SafeAreaProvider>
			{/* The bar unpainted over the glass, or in the list's own colour, so the two read as one. */}
			<Stack.Screen
				options={{
					headerStyle: {
						backgroundColor: glass
							? "transparent"
							: typeof barColour === "string"
								? barColour
								: undefined,
					},
				}}
			/>
			<ContentsList
				glass={glass}
				lines={view?.lines ?? null}
				onChoose={(id) => {
					close();
					view?.choose(id);
				}}
			/>
			<SheetGrabber />
		</SafeAreaProvider>
	);
}

function ContentsList({
	glass,
	lines,
	onChoose,
}: {
	glass: boolean;
	lines: readonly TocLine[] | null;
	onChoose(id: string): void;
}) {
	const insets = useSafeAreaInsets();
	return (
		<ScrollView
			className={glass ? "flex-1" : "flex-1 bg-surface-page"}
			contentInsetAdjustmentBehavior="automatic"
			contentContainerStyle={{
				paddingLeft: insets.left,
				paddingRight: insets.right,
				paddingBottom: GUTTER,
			}}
			testID="contents-list"
		>
			{Platform.OS === "android" ? (
				<View
					className="border-b border-border-subtle pt-6 pb-3"
					style={{ paddingHorizontal: GUTTER }}
				>
					<Text weight="bold" accessibilityRole="header">
						Table of contents
					</Text>
				</View>
			) : null}
			{lines === null ? (
				<View style={{ padding: GUTTER }}>
					<Text tone="muted">This document is no longer open.</Text>
				</View>
			) : (
				lines.map((line) => (
					<Pressable
						key={line.id}
						role="button"
						accessibilityLabel={lineLabel(line)}
						onPress={() => onChoose(line.id)}
						className="border-b border-border-subtle py-3"
						style={{ paddingLeft: GUTTER + line.depth * INDENT, paddingRight: GUTTER }}
					>
						<Text
							weight={line.depth === 0 ? "semibold" : "regular"}
							tone={line.kind === "tab" ? "muted" : "body"}
						>
							{line.label}
						</Text>
					</Pressable>
				))
			)}
		</ScrollView>
	);
}
