import { Stack } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useCopyText } from "@mdxserve/ui/primitives/clipboard";
import { Pressable } from "@mdxserve/ui/primitives/Pressable";
import { Text } from "@mdxserve/ui/primitives/Text";
import { formatAboutText, useAboutSections } from "../../../src/app-info";
import { useSideInsets } from "../../../src/side-insets";

/** How long the button says "Copied" before it offers to copy again. */
const COPIED_FOR_MS = 2000;

type CopyState = "idle" | "copied" | "failed";

const COPY_WORDS: Record<CopyState, string> = {
	idle: "Copy details",
	copied: "Copied",
	failed: "Could not copy",
};

/**
 * The app's version and the device's details on one page, to screenshot or copy into a GitHub
 * issue. Each value can be selected; Copy details copies the page as plain text.
 */
export default function About() {
	const sections = useAboutSections();
	const copyText = useCopyText();
	const sideInsets = useSideInsets();
	const [copyState, setCopyState] = useState<CopyState>("idle");

	useEffect(() => {
		if (copyState === "idle") return;
		const timer = setTimeout(() => setCopyState("idle"), COPIED_FOR_MS);
		return () => clearTimeout(timer);
	}, [copyState]);

	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			contentContainerStyle={[styles.screen, sideInsets]}
			testID="about-content"
		>
			<Stack.Screen options={{ title: "About" }} />
			{sections.map((section) => (
				<View key={section.title} style={styles.section}>
					<Text size="sm" weight="semibold" tone="muted" accessibilityRole="header">
						{section.title}
					</Text>
					{section.fields.map((field) => (
						<View key={field.label} className="flex-row gap-3 border-b border-border-subtle py-1">
							<Text size="sm" tone="muted" style={styles.label}>
								{field.label}
							</Text>
							<Text size="sm" selectable={true} style={styles.value}>
								{field.value}
							</Text>
						</View>
					))}
				</View>
			))}
			{copyText === null ? null : (
				<View style={styles.actions}>
					<Pressable
						onPress={() => {
							copyText(formatAboutText(sections)).then(
								() => setCopyState("copied"),
								() => setCopyState("failed"),
							);
						}}
						accessibilityLabel={COPY_WORDS[copyState]}
						className="rounded-md bg-surface-inverse px-4 py-2"
					>
						<Text weight="semibold" className="text-text-inverse">
							{COPY_WORDS[copyState]}
						</Text>
					</Pressable>
				</View>
			)}
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	screen: { gap: 16, paddingVertical: 16 },
	section: { gap: 2 },
	label: { width: 128 },
	value: { flex: 1 },
	actions: { flexDirection: "row" },
});
