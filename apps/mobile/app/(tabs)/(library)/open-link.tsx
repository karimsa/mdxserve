import type { AppLink } from "@mdxserve/shared/pairing";
import { Stack, useRouter } from "expo-router";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { Pressable } from "@mdxserve/ui/primitives/Pressable";
import { Text } from "@mdxserve/ui/primitives/Text";
import { appLinkVersion, onAppLink, takeAppLink } from "../../../src/servers/app-link";
import {
	CheckingRow,
	CodeStageView,
	isConfirmation,
	useCodeFlow,
} from "../../../src/servers/code-flow";
import { useSideInsets } from "../../../src/side-insets";

const USED = "This link was already used. Open it again, or scan the code.";

/**
 * A pairing link opened from Safari ("Open in app") or another app. Any page or app can open
 * `mdxserve://pair` pointing at any address, so, as for a scanned code, the server's card shows
 * what answered and nothing is redeemed until the reader taps Pair. The same reach rule and
 * messages as the scanner apply. In the Library stack, so Done returns to the home screen. Each
 * link gets its own flow, so a slow answer for an earlier one can never replace it.
 */
export default function OpenLink() {
	const version = useSyncExternalStore(onAppLink, appLinkVersion);
	const [current, setCurrent] = useState<{ key: number; link: AppLink | undefined }>({
		key: 0,
		link: undefined,
	});
	const taken = useRef(false);

	useEffect(() => {
		const link = takeAppLink();
		// None held: the link was already used, unless this screen already took one.
		if (link === undefined && taken.current) return;
		taken.current = true;
		setCurrent((previous) => ({ key: previous.key + 1, link }));
	}, [version]);

	return (
		<>
			<Stack.Screen options={{ title: "Pair" }} />
			{current.key === 0 ? null : <LinkView key={current.key} link={current.link} />}
		</>
	);
}

/** The screen around what is not the confirmation page: a refusal, or "Checking…". */
function Plain({ children }: { children: ReactNode }) {
	const sideInsets = useSideInsets();
	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			contentContainerStyle={[styles.screen, sideInsets]}
			testID="open-link-content"
		>
			<View style={styles.column}>{children}</View>
		</ScrollView>
	);
}

function LinkView({ link }: { link: AppLink | undefined }) {
	const router = useRouter();
	const flow = useCodeFlow();
	const begun = useRef(false);
	const startFlow = useRef(flow.start);
	startFlow.current = flow.start;

	useEffect(() => {
		if (begun.current || link?.kind !== "pair") return;
		begun.current = true;
		void startFlow.current(
			{ kind: "pair", origin: link.origin, code: link.code },
			{ confirm: true },
		);
	}, [link]);

	const home = () => router.dismissTo("/");
	if (link?.kind !== "pair") {
		return (
			<Plain>
				<Text paragraph={true} accessibilityRole="alert">
					{link === undefined ? USED : link.message}
				</Text>
				<Pressable onPress={home} className="self-start rounded-md px-4 py-2">
					<Text weight="semibold">Done</Text>
				</Pressable>
			</Plain>
		);
	}
	const { stage } = flow;
	if (stage === undefined || stage.kind === "added") return <Plain>{null}</Plain>;
	if (stage.kind === "checking") {
		return (
			<Plain>
				<CheckingRow host={stage.host} />
			</Plain>
		);
	}
	if (isConfirmation(stage)) {
		return <CodeStageView stage={stage} flow={flow} resetLabel="Cancel" onReset={home} />;
	}
	return (
		<Plain>
			<CodeStageView stage={stage} flow={flow} resetLabel="Cancel" onReset={home} />
		</Plain>
	);
}

const styles = StyleSheet.create({
	screen: { paddingVertical: 16 },
	column: { gap: 12, width: "100%", maxWidth: 640, alignSelf: "center" },
});
