import { Stack, useRouter } from "expo-router";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { Pressable } from "@mdxserve/ui/primitives/Pressable";
import { Text } from "@mdxserve/ui/primitives/Text";
import { appLinkVersion, onAppLink, takeAppLink } from "../../../src/servers/app-link";
import { CheckingRow, CodeStageView, useCodeFlow } from "../../../src/servers/code-flow";
import { useSideInsets } from "../../../src/side-insets";

/**
 * A pairing link opened from Safari ("Open in app") or another app. Any page or app can open
 * `mdxserve://pair` pointing at any address, so, as for a scanned code, the server's card shows
 * what answered and nothing is redeemed until the reader taps Pair. The same reach rule and
 * messages as the scanner apply. In the Library stack, so Done returns to the home screen.
 */
export default function OpenLink() {
	const router = useRouter();
	const flow = useCodeFlow();
	const sideInsets = useSideInsets();
	const version = useSyncExternalStore(onAppLink, appLinkVersion);
	const started = useRef(false);
	const [refusal, setRefusal] = useState<string | undefined>();
	// The latest flow, for the effect that runs once per link.
	const startFlow = useRef(flow.start);
	startFlow.current = flow.start;

	useEffect(() => {
		const link = takeAppLink();
		if (link === undefined) {
			if (!started.current)
				setRefusal("This link was already used. Open it again, or scan the code.");
			return;
		}
		started.current = true;
		if (link.kind === "error") {
			setRefusal(link.message);
			return;
		}
		setRefusal(undefined);
		void startFlow.current(
			{ kind: "pair", origin: link.origin, code: link.code },
			{ confirm: true },
		);
		// A new link while this screen is open starts again.
	}, [version]);

	const { stage } = flow;
	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			contentContainerStyle={[styles.screen, sideInsets]}
			testID="open-link-content"
		>
			<Stack.Screen options={{ title: "Pair" }} />
			<View style={styles.column}>
				{stage?.kind === "checking" ? <CheckingRow host={stage.host} /> : null}
				{stage !== undefined && stage.kind !== "checking" && stage.kind !== "added" ? (
					<CodeStageView
						stage={stage}
						flow={flow}
						resetLabel="Cancel"
						onReset={() => router.dismissTo("/")}
					/>
				) : null}
				{stage === undefined && refusal !== undefined ? (
					<>
						<Text paragraph={true} accessibilityRole="alert">
							{refusal}
						</Text>
						<Pressable
							onPress={() => router.dismissTo("/")}
							className="self-start rounded-md px-4 py-2"
						>
							<Text weight="semibold">Done</Text>
						</Pressable>
					</>
				) : null}
			</View>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	screen: { paddingVertical: 16 },
	column: { gap: 12, width: "100%", maxWidth: 640, alignSelf: "center" },
});
