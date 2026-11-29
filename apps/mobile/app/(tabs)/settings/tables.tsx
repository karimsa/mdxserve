import NativeSegmentedControl, {
	type SegmentedControlProps,
} from "@react-native-segmented-control/segmented-control";
import { Stack } from "expo-router";
import type { ComponentType } from "react";
import { ScrollView, StyleSheet, Switch, View } from "react-native";
import { DECIMAL_PLACES, roundNumber } from "@mdxserve/ui/data-table/number-display";
import { Text } from "@mdxserve/ui/primitives/Text";
import { useTableNumbers } from "../../../src/preferences/TableNumbersProvider";
import { useSideInsets } from "../../../src/side-insets";

// The package types its component as a class mixed from React Native's own, which React 19's
// JSX types do not accept; it is the component its props describe (as in CommentsPanel).
const SegmentedControl = NativeSegmentedControl as unknown as ComponentType<SegmentedControlProps>;

/** The number the Decimal places hint rounds, to show what the choice does. */
const EXAMPLE = 3.14159;

/**
 * Settings > Tables: how numbers in tables are shown. Each change takes effect at once in every
 * table and is saved on the device; there is nothing to confirm.
 */
export default function TablesSettings() {
	const sideInsets = useSideInsets();
	const { value, set, saving, problem } = useTableNumbers();
	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			contentContainerStyle={[styles.screen, sideInsets]}
			testID="tables-content"
		>
			<Stack.Screen options={{ title: "Tables" }} />
			<Text size="sm" tone="muted">
				Choose how numbers in tables are shown. Sorting and filtering always use the full values.
			</Text>
			<View className="flex-row items-center gap-3 border-b border-border-subtle py-3">
				<View style={styles.grow}>
					<Text weight="semibold">Round numbers</Text>
					<Text size="sm" tone="muted">
						Show numbers in tables rounded to a few decimal places. Off shows every digit the
						document has.
					</Text>
				</View>
				<Switch
					value={value.round}
					onValueChange={(round) => set({ ...value, round })}
					accessibilityLabel="Round numbers"
					testID="tables-round"
				/>
			</View>
			<View style={styles.places} className="border-b border-border-subtle py-3">
				<Text weight="semibold" tone={value.round ? undefined : "muted"}>
					Decimal places
				</Text>
				<SegmentedControl
					values={DECIMAL_PLACES.map(String)}
					selectedIndex={DECIMAL_PLACES.findIndex((places) => places === value.places)}
					enabled={value.round}
					onChange={(event) => {
						const places = DECIMAL_PLACES[event.nativeEvent.selectedSegmentIndex];
						if (places !== undefined) set({ ...value, places });
					}}
					accessibilityLabel="Decimal places"
					testID="tables-places"
					style={styles.segments}
				/>
				<Text size="sm" tone="muted" testID="tables-places-hint">
					{value.round
						? `Rounded to ${value.places} ${value.places === 1 ? "place" : "places"}: ${EXAMPLE} shows as ${roundNumber(EXAMPLE, value.places)}.`
						: "Turn on Round numbers to choose."}
				</Text>
			</View>
			{problem === undefined ? (
				saving ? (
					<Text size="sm" tone="muted" testID="tables-saving">
						Saving the table setting…
					</Text>
				) : null
			) : (
				<Text size="sm" accessibilityRole="alert">
					{problem}
				</Text>
			)}
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	screen: { gap: 8, paddingVertical: 16 },
	grow: { flex: 1 },
	places: { gap: 8 },
	segments: { height: 32 },
});
