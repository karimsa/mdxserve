import { pairingKindOf } from "@mdxserve/shared/auth-mode";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Alert, ScrollView, StyleSheet, View } from "react-native";
import { Text } from "@mdxserve/ui/primitives/Text";
import { useServers } from "../../../src/servers/ServersProvider";
import { displayName, type AddressSource, type SavedServer } from "../../../src/servers/store";
import { PillButton, TextField } from "../../../src/controls";
import { useSideInsets } from "../../../src/side-insets";
import { NotEncryptedBadge } from "../../../src/servers/NotEncryptedBadge";
import { isPlainHttp } from "../../../src/servers/plain-http";
import { pairOpenForSaved, useAddRoutes } from "../../../src/servers/add-routes";
import { holdsSession, unpairedWords } from "../../../src/servers/pairing-kind";
import { useHasSession } from "../../../src/servers/use-session";
import { isSampleServer } from "../../../src/sample-server/identity";
import { resetSampleServer } from "../../../src/sample-server/lifecycle";
import { useQueryClient } from "@tanstack/react-query";
import { Card } from "../../../src/discovery/FoundCard";
import { Icon } from "@mdxserve/ui/primitives/Icon";

/**
 * One server: the reader's name for it, which saves as it is typed, its addresses, and Remove
 * (C4).
 */
export default function ServerDetails() {
	const { serverId } = useLocalSearchParams<{ serverId: string }>();
	const { loaded, servers, revertCount } = useServers();
	const server = servers.find((candidate) => candidate.id === serverId);
	const sideInsets = useSideInsets();

	if (!loaded) return <Stack.Screen options={{ title: "Server" }} />;
	if (!server) {
		return (
			// A scroll view, so the text starts below the translucent header.
			<ScrollView
				contentInsetAdjustmentBehavior="automatic"
				contentContainerStyle={[styles.screen, sideInsets]}
			>
				<Stack.Screen options={{ title: "Server" }} />
				<Text tone="muted">This server is no longer in the list.</Text>
			</ScrollView>
		);
	}
	// A save that failed puts the stored name back; start the field again from it.
	return <ServerForm key={`${server.id}:${revertCount}`} server={server} />;
}

function ServerForm({ server }: { server: SavedServer }) {
	const router = useRouter();
	const { problem, saving, rename, remove } = useServers();
	const [label, setLabel] = useState(server.label ?? "");
	const sideInsets = useSideInsets();
	const hasSession = useHasSession(server);
	const routes = useAddRoutes();
	const open = pairingKindOf(server.auth) === "open";

	const sample = isSampleServer(server);
	const queryClient = useQueryClient();
	const [resetting, setResetting] = useState(false);
	const [resetProblem, setResetProblem] = useState<string | undefined>();

	function confirmReset() {
		Alert.alert(
			"Reset the sample server?",
			"Your comments, ticked boxes and deletions in it are undone.",
			[
				{ text: "Cancel", style: "cancel" },
				{
					text: "Reset",
					style: "destructive",
					onPress: () => {
						setResetting(true);
						setResetProblem(undefined);
						resetSampleServer(queryClient)
							.catch((error: unknown) =>
								setResetProblem(
									error instanceof Error ? error.message : `It was not reset: ${String(error)}`,
								),
							)
							.finally(() => setResetting(false));
					},
				},
			],
		);
	}

	function confirmRemove() {
		Alert.alert(
			`Remove ${displayName(server)}?`,
			sample
				? "Its comments and changes are deleted from this phone. You can add it again from Add a server."
				: "The app forgets the server and its addresses. You can add it again by its address.",
			[
				{ text: "Cancel", style: "cancel" },
				{
					text: "Remove",
					style: "destructive",
					onPress: () => {
						remove(server.id);
						// The sample has no live updates to say its data changed: drop what the app
						// read of it, so adding it again starts from what it has then.
						if (sample) queryClient.removeQueries({ queryKey: [server.id] });
						router.dismissTo("/servers");
					},
				},
			],
		);
	}

	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			keyboardShouldPersistTaps="handled"
			contentContainerStyle={[styles.screen, sideInsets]}
			testID="server-details-content"
		>
			{/* The screen is about this one server and its Name field says which, so the header does
			    not repeat the name. */}
			<Stack.Screen options={{ title: displayName(server) }} />
			<Text weight="semibold">Name</Text>
			<TextField
				value={label}
				onChangeText={(text) => {
					setLabel(text);
					rename(server.id, text);
				}}
				placeholder={server.name}
				accessibilityLabel="Name for this server"
				maxLength={63}
				autoCorrect={false}
				returnKeyType="done"
			/>
			<Text size="sm" tone="muted" paragraph={true}>
				{saving ? "Saving…" : `Leave it empty to use the server's own name, ${server.name}.`}
			</Text>
			{problem === undefined ? null : (
				<Text paragraph={true} accessibilityRole="alert">
					{problem}
				</Text>
			)}
			{sample ? <OnThisPhone /> : <Addresses server={server} />}
			{holdsSession(server) ? (
				<View style={styles.pairing}>
					<Text weight="semibold" className="mt-4">
						Pairing
					</Text>
					<Text size="sm" tone="muted" paragraph={true}>
						{hasSession === false
							? open
								? server.pairedAt === undefined
									? "Not paired."
									: `${unpairedWords(displayName(server))}.`
								: server.pairedAt === undefined
									? "Not paired. Pair at your computer: run mdxserve pair there and scan the code."
									: "The pairing ended. Pair again at your computer: run mdxserve pair there and scan the code."
							: "Paired. Every use of the app keeps the pairing for another 30 days."}
					</Text>
					{hasSession === false ? (
						<PillButton
							label={open ? (server.pairedAt === undefined ? "Pair" : "Pair again") : "Pair"}
							onPress={() =>
								router.push(
									open
										? pairOpenForSaved(routes, server)
										: { pathname: "/servers/pair", params: { name: displayName(server) } },
								)
							}
						/>
					) : null}
				</View>
			) : null}
			<Text size="sm" tone="muted" paragraph={true}>
				{`mdxserve ${server.version}, ${server.permissions} permissions`}
			</Text>
			<View style={styles.actions}>
				{sample ? (
					<>
						<PillButton
							label="Reset sample server"
							tone="secondary"
							busy={resetting}
							onPress={confirmReset}
							accessibilityHint="Undoes your comments, ticks and deletions"
						/>
						<Text size="sm" tone="muted" paragraph={true} style={styles.caption}>
							Undoes your comments, ticks and deletions.
						</Text>
						{resetProblem === undefined ? null : (
							<Text paragraph={true} accessibilityRole="alert">
								{resetProblem}
							</Text>
						)}
					</>
				) : null}
				<PillButton
					label="Remove server"
					tone="destructive"
					onPress={confirmRemove}
					accessibilityLabel={`Remove ${displayName(server)}`}
				/>
			</View>
		</ScrollView>
	);
}

/** Where an address came from, in words. */
const SOURCE_WORDS: Record<AddressSource, string> = {
	manual: "Entered by you",
	qr: "Scanned",
	"tailnet-peer": "Found on your tailnet",
	reported: "Reported by the server",
	"bonjour-lan": "Found on the network",
	"bonjour-tailnet": "Found on the network",
	sample: "Comes with the app",
};

/** Where each address of a server came from, as a field the reader can copy. */
function Addresses({ server }: { server: SavedServer }) {
	return (
		<>
			<Text weight="semibold" className="mt-4">
				Addresses
			</Text>
			{server.addresses.map((address) => (
				<View key={address.url} style={styles.address}>
					{/* A field that cannot be changed, so the address can be selected and copied. */}
					<TextField
						value={address.url}
						editable={false}
						multiline={true}
						scrollEnabled={false}
						accessibilityLabel={`Address ${address.url}`}
					/>
					<Text size="sm" tone="muted">
						{SOURCE_WORDS[address.source]}
					</Text>
					{isPlainHttp(address.url) ? <NotEncryptedBadge /> : null}
				</View>
			))}
		</>
	);
}

/** In place of the addresses, for the sample server (D1): where it is and what it keeps. */
function OnThisPhone() {
	return (
		<View style={styles.pairing}>
			<Text weight="semibold" className="mt-4">
				On this phone
			</Text>
			<Card>
				<View style={styles.phone}>
					<Icon name="smartphone" size={18} className="text-text-accent" />
					<Text size="sm" paragraph={true} style={styles.grow}>
						Its documents come with the app. Your comments, ticked boxes and deletions stay on this
						phone.
					</Text>
				</View>
			</Card>
		</View>
	);
}

const styles = StyleSheet.create({
	pairing: { gap: 8 },
	screen: { gap: 8, paddingVertical: 16 },
	address: { gap: 4 },
	phone: { flexDirection: "row", alignItems: "flex-start", gap: 12, padding: 14 },
	grow: { flex: 1 },
	caption: { textAlign: "center", marginTop: -2 },
	actions: { marginTop: 16, gap: 10 },
});
