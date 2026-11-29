import { Stack, useFocusEffect } from "expo-router";
import { Fragment, useCallback, useState } from "react";
import {
	ActivityIndicator,
	Alert,
	ScrollView,
	StyleSheet,
	useWindowDimensions,
	View,
} from "react-native";
import { Icon } from "@mdxserve/ui/primitives/Icon";
import { Pressable } from "@mdxserve/ui/primitives/Pressable";
import { Heading, Link, Text } from "@mdxserve/ui/primitives/Text";
import { PillButton, TextField } from "../../../src/controls";
import { Card } from "../../../src/discovery/FoundCard";
import { useSideInsets } from "../../../src/side-insets";
import { parseApiKey } from "../../../src/tailscale/api";
import { PasteButton } from "../../../src/tailscale/PasteButton";
import { TailscaleMark } from "../../../src/tailscale/TailscaleMark";
import { useTailscale, type TailscaleStatus } from "../../../src/tailscale/TailscaleProvider";

/**
 * The admin console's Keys page, where an API access token is made, as Tailscale's API docs
 * link it (tailscale.com/kb/1101/api).
 */
const KEYS_PAGE = "https://console.tailscale.com/admin/settings/keys";

/** Where the key lives and where it goes, one line each. */
const PROMISES = [
	{ icon: "search", text: "Only used to list the devices on your tailnet" },
	{ icon: "lock", text: "Kept in this phone's keychain" },
	{ icon: "arrow-right", text: "Sent only to Tailscale, never to an mdxserve server" },
];

/** From this text size up, Paste goes under the field instead of beside it. */
const STACK_FROM_FONT_SCALE = 1.6;

/**
 * How large Tailscale's mark is drawn in its 56 point tile. Its dots fill 144 of its 169 units,
 * so they are 31 points across, and the 54 points inside the tile's border leave 11.6 points
 * around them: the dot and a half of clear space Tailscale's Brand Toolkit asks for (a dot is
 * 7.7 points here).
 */
const MARK_SIZE = 36;

/** The page with no key: Tailscale's mark in a tile, beside "Connect Tailscale". */
function Intro() {
	return (
		<View style={styles.intro}>
			<View
				className="items-center justify-center rounded-2xl border border-border-default bg-surface-card"
				style={styles.tile}
				accessibilityElementsHidden={true}
				importantForAccessibility="no-hide-descendants"
			>
				<TailscaleMark size={MARK_SIZE} />
			</View>
			<View style={styles.grow}>
				<Heading level={2}>Connect Tailscale</Heading>
				<Text tone="muted">Find your servers from anywhere</Text>
			</View>
		</View>
	);
}

/**
 * The form for a key: the secret field with Paste beside it and Show above it, and Save key,
 * which can be pressed once the field holds an API access token and asks Tailscale first.
 * Paste only fills the field.
 */
function KeyForm() {
	const { save } = useTailscale();
	const { fontScale } = useWindowDimensions();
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

	const parsed = parseApiKey(input);
	const canSave = !saving && parsed.kind === "ok";
	// Something that is not a key says so at once; an empty field says nothing.
	const problem = input.trim().length > 0 && parsed.kind === "error" ? parsed.message : undefined;
	return (
		<View style={styles.form}>
			<View style={styles.labelRow}>
				<Text size="sm" weight="semibold" tone="muted" style={styles.grow}>
					API key
				</Text>
				<Pressable
					onPress={() => setShown((value) => !value)}
					accessibilityLabel={shown ? "Hide the key" : "Show the key"}
					style={styles.textAction}
				>
					<Text size="sm" weight="semibold" tone="accent">
						{shown ? "Hide" : "Show"}
					</Text>
				</Pressable>
			</View>
			<View style={fontScale >= STACK_FROM_FONT_SCALE ? styles.fieldStacked : styles.field}>
				<TextField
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
					style={fontScale >= STACK_FROM_FONT_SCALE ? undefined : styles.grow}
					mono={true}
				/>
				<PasteButton
					onPaste={(text) => {
						setError(undefined);
						setInput(text);
					}}
				/>
			</View>
			{problem === undefined ? null : (
				<Text size="sm" paragraph={true}>
					{problem}
				</Text>
			)}
			<PillButton
				label={saving ? "Checking with Tailscale…" : "Save key"}
				accessibilityLabel="Save key"
				onPress={() => void submit()}
				busy={saving}
				disabled={!canSave}
			/>
			{error === undefined ? null : (
				<Text tone="body" paragraph={true} accessibilityRole="alert">
					{error}
				</Text>
			)}
		</View>
	);
}

/** What the key is for and where it is kept, one line each with its icon. */
function Promises() {
	return (
		<Card>
			{PROMISES.map((line, index) => (
				<Fragment key={line.text}>
					{index === 0 ? null : <View style={styles.promiseRule} className="bg-border-default" />}
					<View style={styles.promise}>
						<Icon name={line.icon} size={18} className="text-text-accent" />
						<Text size="sm" style={styles.grow}>
							{line.text}
						</Text>
					</View>
				</Fragment>
			))}
		</Card>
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
			<PillButton label="Remove key" tone="destructive" onPress={confirmRemove} />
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
						<Intro />
						<KeyForm />
						<Promises />
						<Text size="sm" tone="muted" paragraph={true}>
							{"No key yet? Make one on the "}
							<Link href={KEYS_PAGE}>Keys page of the Tailscale admin console</Link>
							{": Generate access token. It expires after the 1 to 90 days you choose."}
						</Text>
					</>
				) : null}
				{status.kind === "connected" || status.kind === "rejected" ? (
					<SavedKey status={status} />
				) : null}
				{status.kind === "loading" ? null : (
					<Text size="xs" tone="muted" paragraph={true}>
						Tailscale is a registered trademark of Tailscale Inc.
					</Text>
				)}
			</View>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	screen: { paddingVertical: 16 },
	column: { gap: 14, width: "100%", maxWidth: 640, alignSelf: "center" },
	intro: { flexDirection: "row", alignItems: "center", gap: 14 },
	tile: { width: 56, height: 56 },
	form: { gap: 8 },
	labelRow: { flexDirection: "row", alignItems: "center" },
	field: { flexDirection: "row", alignItems: "center", gap: 8 },
	fieldStacked: { gap: 8, alignItems: "flex-start" },
	promise: {
		flexDirection: "row",
		alignItems: "center",
		gap: 12,
		paddingHorizontal: 14,
		paddingVertical: 12,
	},
	promiseRule: { height: StyleSheet.hairlineWidth, marginLeft: 44 },
	grow: { flex: 1 },
	textAction: { minHeight: 44, justifyContent: "center", paddingHorizontal: 8 },
	detail: {
		flexDirection: "row",
		alignItems: "center",
		gap: 12,
		paddingHorizontal: 14,
		paddingVertical: 12,
	},
	hairline: { height: StyleSheet.hairlineWidth, marginLeft: 14 },
});
