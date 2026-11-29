import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { ScrollView, StyleSheet, View } from "react-native";
import { Pressable } from "@mdxserve/ui/primitives/Pressable";
import { Text } from "@mdxserve/ui/primitives/Text";
import { useSideInsets } from "../../../src/side-insets";
import { useAddRoutes } from "../../../src/servers/add-routes";

/**
 * "Pair at your computer" (A4): a server in auth mode jwt opens only after a pairing someone
 * starts at its computer. Opened from a found server's Pair, and from a saved server whose
 * pairing ended.
 */
export default function PairAtComputer() {
	const router = useRouter();
	const routes = useAddRoutes();
	const { name } = useLocalSearchParams<{ name?: string }>();
	const sideInsets = useSideInsets();
	const server = typeof name === "string" && name.length > 0 ? name : "the server's computer";
	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			contentContainerStyle={[styles.screen, sideInsets]}
			testID="pair-at-computer-content"
		>
			<Stack.Screen options={{ title: "Pair at your computer" }} />
			<View style={styles.column}>
				<Text paragraph={true}>
					{`On ${server}, run mdxserve pair in a terminal. Then scan the code it shows.`}
				</Text>
				<Text size="sm" tone="muted" paragraph={true}>
					The code works once, for 10 minutes. Pairing lasts 30 days, and every use of the app
					extends it.
				</Text>
				<Pressable
					onPress={() => router.push(routes.scan)}
					accessibilityLabel="Scan the code"
					className="items-center rounded-xl bg-surface-accent px-4 py-3"
				>
					<Text weight="semibold" className="text-white">
						Scan the code
					</Text>
				</Pressable>
			</View>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	screen: { paddingVertical: 16 },
	column: { gap: 12, width: "100%", maxWidth: 640, alignSelf: "center" },
});
