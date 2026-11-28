import { Stack, useRouter, type Href } from "expo-router";
import { ScrollView, StyleSheet, View } from "react-native";
import { Icon } from "@mdxserve/ui/primitives/Icon";
import { Pressable } from "@mdxserve/ui/primitives/Pressable";
import { Text } from "@mdxserve/ui/primitives/Text";
import { useSideInsets } from "../../../src/side-insets";

interface Category {
	title: string;
	description: string;
	href: Href;
}

/**
 * The categories of settings, in order. Each opens its own screen in the Settings stack; the
 * list itself holds no settings. The component gallery is a page for developers, so it is last.
 */
const CATEGORIES: Category[] = [
	{
		title: "About",
		description: "Version and device details for a bug report",
		href: "/settings/about",
	},
	{
		title: "Component gallery",
		description: "The components the app shares with the web client",
		href: "/settings/gallery",
	},
];

/** The Settings tab: a list of categories. */
export default function Settings() {
	const router = useRouter();
	const sideInsets = useSideInsets();
	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			contentContainerStyle={[styles.screen, sideInsets]}
			testID="settings-content"
		>
			<Stack.Screen options={{ title: "Settings" }} />
			{CATEGORIES.map((category) => (
				<Pressable
					key={category.title}
					onPress={() => router.push(category.href)}
					accessibilityLabel={category.title}
					accessibilityHint={category.description}
					className="flex-row items-center gap-3 border-b border-border-subtle py-3"
				>
					<View style={styles.grow}>
						<Text weight="semibold">{category.title}</Text>
						<Text size="sm" tone="muted">
							{category.description}
						</Text>
					</View>
					<Icon name="chevron-right" size="sm" className="text-text-subtle" />
				</Pressable>
			))}
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	screen: { paddingVertical: 16 },
	grow: { flex: 1 },
});
