import { Stack, useFocusEffect } from "expo-router";
import { Fragment, useCallback, useState } from "react";
import { ActivityIndicator, Alert, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { Pressable } from "@mdxserve/ui/primitives/Pressable";
import { Text } from "@mdxserve/ui/primitives/Text";
import { Card } from "../../../src/discovery/FoundCard";
import { useSideInsets } from "../../../src/side-insets";
import { useTailscale, type TailscaleStatus } from "../../../src/tailscale/TailscaleProvider";

/** Where the key lives and where it goes, under both states of the screen. */
const KEPT_NOTE =
	"The key is only used to list the devices on your tailnet. It is kept in this phone's keychain and sent only to Tailscale, never to an mdxserve server.";

/** Tailscale's own words for access tokens (tailscale.com/docs/reference/tailscale-api). */
const MAKE_NOTE =
	"Make one in the Tailscale admin console, on the Keys page under Settings: Generate access token. It has the same permissions as the user who creates it, which must be an Owner, Admin, IT admin or Network admin of the tailnet, and it expires after the 1 to 90 days you choose. When it expires, add a new one here.";

/** The form for a key: a secret field, Show to check it, and Save key, which asks Tailscale first. */
function KeyForm() {
	const { save } = useTailscale();
	const [input, setInput] = useState("");
	const [shown, setShown] = useState(false);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | undefined>();

	async function submit() {
		setSaving(true);
		setError(undefined);
		const result = await save(input);
		setSaving(false);
		if (result.kind === "error") setError(result.message);
		else setInput("");
	}

	const canSave = !saving && input.trim().length > 0;
	return (
		<>
			<Card>
				<View style={styles.form}>
					<Text size="sm" weight="semibold" tone="muted">
						API key
					</Text>
					<View style={styles.field}>
						<TextInput
							value={input}
							onChangeText={setInput}
							onSubmitEditing={() => {
								if (canSave) void submit();
							}}
							placeholder="tskey-api-…"
							accessibilityLabel="Tailscale API key"
							secureTextEntry={!shown}
							autoCapitalize="none"
							autoCorrect={false}
							spellCheck={false}
							autoComplete="off"
							textContentType="none"
							importantForAutofill="no"
							returnKeyType="done"
							editable={!saving}
							style={styles.grow}
							className="rounded-md border border-border-default bg-surface-page px-3 py-2 font-mono text-text-body"
						/>
						<Pressable
							onPress={() => setShown((value) => !value)}
							accessibilityLabel={shown ? "Hide the key" : "Show the key"}
							className="rounded-md px-2 py-2"
						>
							<Text size="sm" weight="semibold" tone="accent">
								{shown ? "Hide" : "Show"}
							</Text>
						</Pressable>
					</View>
					<Pressable
						onPress={() => void submit()}
						disabled={!canSave}
						accessibilityLabel="Save key"
						accessibilityState={{ disabled: !canSave, busy: saving }}
						className={`flex-row items-center justify-center gap-2 rounded-xl py-3 ${canSave ? "bg-surface-accent" : "bg-surface-hover"}`}
					>
						{saving ? <ActivityIndicator size="small" /> : null}
						<Text weight="semibold" className={canSave ? "text-white" : "text-text-subtle"}>
							{saving ? "Checking with Tailscale…" : "Save key"}
						</Text>
					</Pressable>
				</View>
			</Card>
			{error === undefined ? null : (
				<Text tone="body" paragraph={true} accessibilityRole="alert">
					{error}
				</Text>
			)}
		</>
	);
}

interface DetailRow {
	label: string;
	value: string;
	tone: "accent" | "muted" | "body";
}

function detailRows(
	status: Extract<TailscaleStatus, { kind: "connected" | "rejected" }>,
): DetailRow[] {
	const key = { label: "API key", value: `Ends in ${status.hint}`, tone: "muted" as const };
	if (status.kind === "rejected") {
		return [{ label: "Status", value: "Key rejected", tone: "body" }, key];
	}
	return [
		{ label: "Status", value: "Connected", tone: "accent" },
		key,
		{
			label: "Devices on your tailnet",
			value: status.deviceCount === undefined ? "…" : String(status.deviceCount),
			tone: "muted",
		},
	];
}

/** The saved key: its state, its last four characters, the device count, and Remove key. */
function SavedKey({
	status,
}: {
	status: Extract<TailscaleStatus, { kind: "connected" | "rejected" }>;
}) {
	const { remove } = useTailscale();
	const [error, setError] = useState<string | undefined>();

	function confirmRemove() {
		Alert.alert(
			"Remove the Tailscale API key?",
			"The app stops looking for servers on your tailnet. Servers you have already added stay.",
			[
				{ text: "Cancel", style: "cancel" },
				{
					text: "Remove",
					style: "destructive",
					onPress: () => {
						void remove().then((result) =>
							setError(result.kind === "error" ? result.message : undefined),
						);
					},
				},
			],
		);
	}

	return (
		<>
			{status.kind === "rejected" ? (
				<Text paragraph={true} accessibilityRole="alert">
					Tailscale rejected the saved key. It may have expired or been revoked. Remove it and add a
					new one.
				</Text>
			) : null}
			<Card>
				{detailRows(status).map((row, index) => (
					<Fragment key={row.label}>
						{index === 0 ? null : <View style={styles.hairline} className="bg-border-default" />}
						<View style={styles.detail} accessible={true}>
							<Text style={styles.grow}>{row.label}</Text>
							<Text weight="semibold" tone={row.tone}>
								{row.value}
							</Text>
						</View>
					</Fragment>
				))}
			</Card>
			<Pressable
				onPress={confirmRemove}
				accessibilityLabel="Remove key"
				className="items-center rounded-xl bg-status-danger-solid py-3"
			>
				<Text weight="semibold" className="text-white">
					Remove key
				</Text>
			</Pressable>
			{error === undefined ? null : (
				<Text paragraph={true} accessibilityRole="alert">
					{error}
				</Text>
			)}
			<Text size="sm" tone="muted" paragraph={true}>
				Removing the key stops the app from looking for servers on your tailnet. Servers you have
				already added stay.
			</Text>
		</>
	);
}

/**
 * Settings, Tailscale: the API key the app lists the tailnet's devices with. Adding one checks
 * it with Tailscale before it is kept in the keychain; the screen shows only its last four
 * characters. Opening the screen asks Tailscale again, so an expired key is noticed here.
 */
export default function TailscaleSettings() {
	const { status, listDevices } = useTailscale();
	const sideInsets = useSideInsets();
	const connected = status.kind === "connected";
	useFocusEffect(
		useCallback(() => {
			if (connected) void listDevices();
		}, [connected, listDevices]),
	);

	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			keyboardShouldPersistTaps="handled"
			contentContainerStyle={[styles.screen, sideInsets]}
			testID="tailscale-settings-content"
		>
			<Stack.Screen options={{ title: "Tailscale" }} />
			<View style={styles.column}>
				{status.kind === "loading" ? <ActivityIndicator /> : null}
				{status.kind === "none" ? (
					<>
						<Text paragraph={true}>
							Add a Tailscale API key and the app can find the servers on your tailnet from
							anywhere.
						</Text>
						<KeyForm />
						<Text size="sm" tone="muted" paragraph={true}>
							{KEPT_NOTE}
						</Text>
						<Text size="sm" tone="muted" paragraph={true}>
							{MAKE_NOTE}
						</Text>
					</>
				) : null}
				{status.kind === "connected" || status.kind === "rejected" ? (
					<SavedKey status={status} />
				) : null}
			</View>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	screen: { paddingVertical: 16 },
	column: { gap: 14, width: "100%", maxWidth: 640, alignSelf: "center" },
	form: { gap: 10, padding: 14 },
	field: { flexDirection: "row", alignItems: "center", gap: 8 },
	grow: { flex: 1 },
	detail: {
		flexDirection: "row",
		alignItems: "center",
		gap: 12,
		paddingHorizontal: 14,
		paddingVertical: 12,
	},
	hairline: { height: StyleSheet.hairlineWidth, marginLeft: 14 },
});
