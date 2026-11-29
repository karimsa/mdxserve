import { Stack, useRouter, type Href } from "expo-router";
import { ScrollView, StyleSheet, View } from "react-native";
import { Icon } from "@mdxserve/ui/primitives/Icon";
import { Pressable } from "@mdxserve/ui/primitives/Pressable";
import { Text } from "@mdxserve/ui/primitives/Text";
import { useSideInsets } from "../../../src/side-insets";
import { useTailscale } from "../../../src/tailscale/TailscaleProvider";

interface Category {
	title: string;
	description: string;
	href: Href;
	/** What the row says at its trailing edge, from the category's state. */
	trailing?: "tailscale";
}

/**
 * The categories of settings, in order. Each opens its own screen in the Settings stack; the
 * list itself holds no settings. The component gallery is a page for developers, so it is last,
 * and a release build has none (app/(tabs)/settings/gallery.tsx): the variable is tested here
 * so that Metro, which inlines it, leaves the row out of a release bundle.
 */
const CATEGORIES: Category[] = [
	{
		title: "Tailscale",
		description: "Find the servers on your tailnet",
		href: "/settings/tailscale",
		trailing: "tailscale",
	},
	{
		title: "Tables",
		description: "How numbers in tables are rounded",
		href: "/settings/tables",
	},
	{
		title: "About",
		description: "Version and device details for a bug report",
		href: "/settings/about",
	},
	...(process.env.EXPO_PUBLIC_APP_VARIANT === "release"
		? []
		: [
				{
					title: "Component gallery",
					description: "The components the app shares with the web client",
					href: "/settings/gallery" as const,
				},
			]),
];

/** The Settings tab: a list of categories. */
export default function Settings() {
	const router = useRouter();
	const sideInsets = useSideInsets();
	const tailscale = useTailscale().status;
	const trailing = {
		tailscale:
			tailscale.kind === "connected"
				? "Connected"
				: tailscale.kind === "loading"
					? ""
					: "Not connected",
	};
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
					accessibilityLabel={
						category.trailing === undefined
							? category.title
							: `${category.title}, ${trailing[category.trailing]}`
					}
					accessibilityHint={category.description}
					className="flex-row items-center gap-3 border-b border-border-subtle py-3"
				>
					<View style={styles.grow}>
						<Text weight="semibold">{category.title}</Text>
						<Text size="sm" tone="muted">
							{category.description}
						</Text>
					</View>
					{category.trailing === undefined ? null : (
						<Text size="sm" tone="muted">
							{trailing[category.trailing]}
						</Text>
					)}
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
