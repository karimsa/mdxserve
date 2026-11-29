import { Stack } from "expo-router";
import { useMemo } from "react";
import { Alert, ScrollView, StyleSheet } from "react-native";
import { DocumentEnvironmentProvider } from "@mdxserve/ui/document/environment";
import { appDocumentEnvironment } from "../document-environment";
import { useSideInsets } from "../side-insets";
import { TableMenuCheck } from "../table-menu/TableMenuCheck";

/**
 * Settings → Table menu check, for developers: a development build and Metro have it, a release
 * build does not (app/(tabs)/settings/gallery.tsx). The rest of what was the component gallery is
 * the sample server's Developer checks folder now; this check moves there too once the table
 * cell comment work lands.
 */
export function Gallery() {
	const sideInsets = useSideInsets();
	const environment = useMemo(
		() => ({ ...appDocumentEnvironment, openLink: (href: string) => Alert.alert("Link", href) }),
		[],
	);
	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			contentContainerStyle={[styles.screen, sideInsets]}
			testID="gallery-content"
		>
			<Stack.Screen options={{ title: "Table menu check" }} />
			<DocumentEnvironmentProvider value={environment}>
				<TableMenuCheck />
			</DocumentEnvironmentProvider>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	screen: { gap: 12, paddingVertical: 16 },
});
