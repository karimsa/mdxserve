import { Stack, useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { Pressable } from "@mdxserve/ui/primitives/Pressable";
import { Text } from "@mdxserve/ui/primitives/Text";
import { PAIR_PATH, parseScannedCode } from "@mdxserve/shared/pairing";
import { CheckingRow, CodeStageView, useCodeFlow } from "../../../src/servers/code-flow";
import { useServers } from "../../../src/servers/ServersProvider";
import { useAddRoutes } from "../../../src/servers/add-routes";
import { useSideInsets } from "../../../src/side-insets";

/**
 * Add a server by typing its address ("Add manually" on Add a server). The app asks it for
 * `getServerInfo` (five seconds at most) and adds it only when it answers as an mdxserve
 * server (C2). A pairing link (`<origin>/pair?code=…`) or an address code (`#mdxserve=<id>`)
 * pasted here goes through exactly what the scanner does with it, read by the same parser; the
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
		const text = address.trim();
		const code = parseScannedCode(text);
		if (code.kind === "pair" || (code.kind === "address" && code.serverId !== undefined)) {
			setAddress("");
			await flow.start(code);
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

	const canAdd = loaded && !adding && address.trim().length > 0;
	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			keyboardShouldPersistTaps="handled"
			contentContainerStyle={[styles.screen, sideInsets]}
			testID="add-address-content"
		>
			<Stack.Screen options={{ title: "Add by address" }} />
			{flow.stage === undefined ? (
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
						editable={!adding}
						className="rounded-md border border-border-default bg-surface-card px-3 py-2 font-sans text-text-body"
					/>
					<Text size="sm" tone="muted" paragraph={true}>
						The tailnet address that tailscale serve prints, or http:// with the Mac's LAN address
						and port.
					</Text>
					{error === undefined ? null : (
						<Text tone="body" paragraph={true} accessibilityRole="alert">
							{error}
						</Text>
					)}
					<View style={styles.actions}>
						<Pressable
							onPress={() => void add()}
							disabled={!canAdd}
							accessibilityState={{ disabled: !canAdd, busy: adding }}
							className="flex-row items-center gap-2 rounded-md bg-surface-accent-soft px-4 py-2"
						>
							{adding ? <ActivityIndicator size="small" /> : null}
							<Text weight="semibold" tone="accent">
								{adding ? "Checking…" : "Add"}
							</Text>
						</Pressable>
					</View>
				</>
			) : flow.stage.kind === "checking" ? (
				<CheckingRow host={flow.stage.host} />
			) : (
				// A link was read: its server's card, as the scanner shows it, and no field.
				<CodeStageView
					stage={flow.stage}
					flow={flow}
					resetLabel="Change the address"
					onReset={flow.reset}
				/>
			)}
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	screen: { gap: 8, paddingVertical: 16 },
	actions: { flexDirection: "row", marginTop: 8 },
});
