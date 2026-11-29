import { Stack, useIsFocused, useRouter } from "expo-router";
import { useState } from "react";
import { Linking, ScrollView, StyleSheet, View } from "react-native";
import { Pressable } from "@mdxserve/ui/primitives/Pressable";
import { Text } from "@mdxserve/ui/primitives/Text";
import { Card, FoundList, SectionHeader } from "../../../src/discovery/FoundCard";
import type { FoundRow } from "../../../src/discovery/found";
import { useAppActive } from "../../../src/discovery/use-app-active";
import {
	useFoundServers,
	type NetworkSection,
	type TailnetSection,
} from "../../../src/discovery/use-found-servers";
import { useSideInsets } from "../../../src/side-insets";
import { useAddRoutes } from "../../../src/servers/add-routes";

/** A message in a card, with an optional button under it. */
function Notice({
	children,
	action,
}: {
	children: string;
	action?: { label: string; onPress: () => void };
}) {
	return (
		<Card>
			<View style={styles.notice}>
				<Text size="sm" tone="muted" paragraph={true}>
					{children}
				</Text>
				{action === undefined ? null : (
					<Pressable
						onPress={action.onPress}
						accessibilityLabel={action.label}
						className="items-center rounded-xl bg-surface-accent px-4 py-3"
					>
						<Text weight="semibold" className="text-white">
							{action.label}
						</Text>
					</Pressable>
				)}
			</View>
		</Card>
	);
}

function NetworkBody({
	section,
	onAdd,
	onPair,
}: {
	section: NetworkSection;
	onAdd: (row: FoundRow) => void;
	onPair: (row: FoundRow) => void;
}) {
	switch (section.kind) {
		case "unavailable":
			return (
				<Notice>
					Finding servers on this network needs the full mdxserve app, and this one (Expo Go, or an
					older build) cannot look for them. Add a server manually or through your tailnet.
				</Notice>
			);
		case "denied":
			return (
				<Notice action={{ label: "Open Settings", onPress: () => void Linking.openSettings() }}>
					mdxserve is not allowed to look for servers on this network. Turn on Local Network for
					mdxserve in Settings.
				</Notice>
			);
		case "failed":
			return <Notice>{`Could not look for servers on this network: ${section.message}`}</Notice>;
		case "ok":
			return section.rows.length === 0 ? (
				<Notice>
					No servers found yet. A server shows up here when it is running on the same Wi-Fi.
				</Notice>
			) : (
				<FoundList rows={section.rows} onAdd={onAdd} onPair={onPair} />
			);
	}
}

function TailnetBody({
	section,
	onAdd,
	onPair,
	onConnect,
}: {
	section: TailnetSection;
	onAdd: (row: FoundRow) => void;
	onPair: (row: FoundRow) => void;
	onConnect: () => void;
}) {
	const connect = { label: "Connect Tailscale in Settings", onPress: onConnect };
	switch (section.kind) {
		case "not-connected":
			return (
				<Notice action={connect}>
					Tailscale is not connected. Connect it to find the servers on your tailnet from anywhere.
				</Notice>
			);
		case "rejected":
			return (
				<Notice action={connect}>
					Tailscale rejected the API key. It may have expired or been revoked. Add a new one in
					Settings.
				</Notice>
			);
		case "busy":
			return <Notice>Tailscale is busy. The app will look again in a minute.</Notice>;
		case "failed":
			return <Notice>{section.message}</Notice>;
		case "ok":
			if (section.rows.length > 0) {
				return <FoundList rows={section.rows} onAdd={onAdd} onPair={onPair} />;
			}
			if (section.looking) return null;
			return (
				<Notice>
					{section.asked === 0
						? "No computers on your tailnet are online."
						: "No servers found on your tailnet. Each computer is asked at port 4040, where tailscale serve publishes mdxserve. If Tailscale is off on this phone, turn it on."}
				</Notice>
			);
	}
}

/**
 * Add a server: the servers found on this network (Bonjour) and on the reader's tailnet (the
 * Tailscale API), each confirmed with `getServerInfo` before Add is offered, and "Add
 * manually" for a typed address. It looks only while it is on screen and the app is open.
 */
export default function AddServer() {
	const router = useRouter();
	const routes = useAddRoutes();
	const sideInsets = useSideInsets();
	const focused = useIsFocused();
	const appActive = useAppActive();
	const found = useFoundServers(focused && appActive);
	const [error, setError] = useState<string | undefined>();

	function add(row: FoundRow) {
		const result = found.add(row);
		setError(result.kind === "error" ? result.message : undefined);
	}

	// A server that needs pairing is added by pairing with it: say how, then scan its code.
	function pair(row: FoundRow) {
		router.push({ pathname: routes.pair, params: { name: row.name } });
	}

	const networkLooking = found.network.kind === "ok" && found.network.looking;
	const tailnetLooking = found.tailnet.kind === "ok" && found.tailnet.looking;
	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			contentContainerStyle={[styles.screen, sideInsets]}
			testID="add-server-content"
		>
			<Stack.Screen options={{ title: "Add a server" }} />
			<View style={styles.column}>
				<View style={styles.section}>
					<SectionHeader title="On this network" looking={networkLooking} />
					<NetworkBody section={found.network} onAdd={add} onPair={pair} />
				</View>
				<View style={styles.section}>
					<SectionHeader title="On your tailnet" looking={tailnetLooking} />
					<TailnetBody
						section={found.tailnet}
						onAdd={add}
						onPair={pair}
						onConnect={() => router.push("/settings/tailscale")}
					/>
				</View>
				{error === undefined ? null : (
					<Text tone="body" paragraph={true} accessibilityRole="alert">
						{error}
					</Text>
				)}
				<Pressable
					onPress={() => router.push(routes.scan)}
					accessibilityLabel="Scan a code"
					accessibilityHint="Scan the code mdxserve pair prints"
					className="items-center rounded-2xl border border-border-strong py-3"
				>
					<Text weight="semibold">Scan a code</Text>
				</Pressable>
				<Pressable
					onPress={() => router.push(routes.addAddress)}
					accessibilityLabel="Add manually"
					accessibilityHint="Type a server's address"
					className="items-center rounded-2xl border border-border-strong py-3"
				>
					<Text weight="semibold">Add manually</Text>
				</Pressable>
			</View>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	screen: { paddingVertical: 16 },
	// Folded the screen is 382 pt wide beside the rail; unfolded the column stays readable.
	column: { gap: 20, width: "100%", maxWidth: 640, alignSelf: "center" },
	section: { gap: 8 },
	notice: { gap: 12, padding: 14 },
});
