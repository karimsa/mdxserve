import { Stack, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { Pressable } from "@mdxserve/ui/primitives/Pressable";
import { Text } from "@mdxserve/ui/primitives/Text";
import { PAIR_PATH, parseScannedCode } from "@mdxserve/shared/pairing";
import { CodeStageView, useCodeFlow } from "../../../src/servers/code-flow";
import { useServers } from "../../../src/servers/ServersProvider";
import { useAddRoutes } from "../../../src/servers/add-routes";
import { useSideInsets } from "../../../src/side-insets";

/**
 * Add a server by typing its address ("Add manually" on Add a server). The app asks it for
 * `getServerInfo` (five seconds at most) and adds it only when it answers as an mdxserve
 * server (C2). A pairing link (`<origin>/pair?code=…`) or an address code (`#mdxserve=<id>`)
 * pasted here goes through exactly what the scanner does with it, read by the same parser, but
 * pairs or adds at once on Add, with no card to confirm: the reader pasted it on purpose. The
 * field is cleared once a link is read, so the code is never on screen or in the route.
 */
export default function AddByAddress() {
	const router = useRouter();
	const { loaded, addByAddress } = useServers();
	const flow = useCodeFlow();
	const routes = useAddRoutes();
	const [address, setAddress] = useState("");
	const [adding, setAdding] = useState(false);
	const [error, setError] = useState<string | undefined>();
	const sideInsets = useSideInsets();

	async function add() {
		setError(undefined);
		flow.reset();
		const text = address.trim();
		const code = parseScannedCode(text);
		if (code.kind === "pair" || (code.kind === "address" && code.serverId !== undefined)) {
			// The link leaves the field as soon as it is read; Try again works from memory.
			setAddress("");
			await flow.start(code, { confirm: false });
			return;
		}
		if (code.kind === "error" && URL.canParse(text) && new URL(text).pathname === PAIR_PATH) {
			setAddress("");
			setError("That pairing link is not complete. Copy the whole link mdxserve pair prints.");
			return;
		}
		setAdding(true);
		const result = await addByAddress(address);
		setAdding(false);
		if (result.kind === "error") {
			setError(result.message);
			return;
		}
		// Back to the list, also when Add was opened by a link with nothing under it.
		router.dismissTo(routes.home);
	}

	const { stage } = flow;
	// A link being checked or paired: the screen is busy, as for a typed address.
	const linkBusy = stage?.kind === "checking" || (stage?.kind === "pairable" && stage.pairing);
	const busy = adding || linkBusy;
	const canAdd = loaded && !busy && address.trim().length > 0;
	const busyWords = stage?.kind === "pairable" ? "Pairing…" : "Checking…";

	// An address code's server was added at once: back where Add was opened from.
	useEffect(() => {
		if (stage?.kind === "added") router.dismissTo(routes.home);
	}, [stage, router, routes.home]);
	// Paired: the confirmation page, as after a scan, fills the screen.
	if (stage?.kind === "paired") {
		return (
			<>
				<Stack.Screen options={{ title: "Add by address" }} />
				<CodeStageView stage={stage} flow={flow} resetLabel="Add another" onReset={flow.reset} />
			</>
		);
	}
	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			keyboardShouldPersistTaps="handled"
			contentContainerStyle={[styles.screen, sideInsets]}
			testID="add-address-content"
		>
			<Stack.Screen options={{ title: "Add by address" }} />
			<>
				<Text weight="semibold">Address</Text>
				<TextInput
					value={address}
					onChangeText={setAddress}
					onSubmitEditing={() => {
						if (canAdd) void add();
					}}
					placeholder="https://your-mac.your-tailnet.ts.net:4040"
					accessibilityLabel="Server address"
					autoCapitalize="none"
					autoCorrect={false}
					autoFocus={true}
					keyboardType="url"
					returnKeyType="go"
					textContentType="URL"
					editable={!busy}
					className="rounded-md border border-border-default bg-surface-card px-3 py-2 font-sans text-text-body"
				/>
				<Text size="sm" tone="muted" paragraph={true}>
					The tailnet address that tailscale serve prints, or http:// with the Mac's LAN address and
					port. A pairing link that mdxserve pair prints pairs at once.
				</Text>
				{error === undefined ? null : (
					<Text tone="body" paragraph={true} accessibilityRole="alert">
						{error}
					</Text>
				)}
				{stage?.kind === "failed" ? (
					<Text tone="body" paragraph={true} accessibilityRole="alert">
						{stage.message}
					</Text>
				) : null}
				<View style={styles.actions}>
					<Pressable
						onPress={() => void add()}
						disabled={!canAdd}
						accessibilityLabel={busy ? (linkBusy ? busyWords : "Checking…") : "Add"}
						accessibilityState={{ disabled: !canAdd, busy }}
						className="flex-row items-center gap-2 rounded-md bg-surface-accent-soft px-4 py-2"
					>
						{busy ? <ActivityIndicator size="small" /> : null}
						<Text weight="semibold" tone="accent">
							{busy ? (linkBusy ? busyWords : "Checking…") : "Add"}
						</Text>
					</Pressable>
					{stage?.kind === "failed" && stage.again !== undefined ? (
						<Pressable onPress={stage.again} className="rounded-md px-4 py-2">
							<Text weight="semibold">Try again</Text>
						</Pressable>
					) : null}
				</View>
			</>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	screen: { gap: 8, paddingVertical: 16 },
	actions: { flexDirection: "row", marginTop: 8 },
});
