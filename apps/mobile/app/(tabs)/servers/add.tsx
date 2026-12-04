import { Stack, useIsFocused, useRouter } from "expo-router";
import { useState } from "react";
import { Linking, Platform, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { Icon } from "@mdxserve/ui/primitives/Icon";
import { Pressable } from "@mdxserve/ui/primitives/Pressable";
import { Text } from "@mdxserve/ui/primitives/Text";
import { FoundList, SectionHeader } from "../../../src/discovery/FoundCard";
import type { FoundRow } from "../../../src/discovery/found";
import { useAppActive } from "../../../src/discovery/use-app-active";
import {
	useFoundServers,
	type NetworkSection,
	type TailnetSection,
} from "../../../src/discovery/use-found-servers";
import { useSideInsets } from "../../../src/side-insets";
import { pairOpenFor, useAddRoutes } from "../../../src/servers/add-routes";
import { useServers } from "../../../src/servers/ServersProvider";
import { isSampleServer } from "../../../src/sample-server/identity";
import { SampleRow } from "../../../src/sample-server/SampleRow";

/** A short state of a section, in one line of small muted text, with an optional inline link. */
function Note({
	children,
	link,
}: {
	children: string;
	link?: { label: string; onPress: () => void; after: string };
}) {
	return (
		<Text size="sm" tone="muted" paragraph={true}>
			{children}
			{link === undefined ? null : (
				<>
					{" "}
					<Text size="sm" tone="accent" accessibilityRole="link" onPress={link.onPress}>
						{link.label}
					</Text>
					{link.after}
				</>
			)}
		</Text>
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
				<Note>
					Finding servers on this network needs the full mdxserve app, and this one (Expo Go, or an
					older build) cannot look for them. Add a server manually or through your tailnet.
				</Note>
			);
		case "denied":
			return (
				<Note
					link={{
						// The permission's name in each system's Settings.
						label: Platform.OS === "android" ? "Allow Nearby devices" : "Turn on Local Network",
						onPress: () => void Linking.openSettings(),
						after: " for mdxserve in Settings.",
					}}
				>
					mdxserve is not allowed to look for servers on this network.
				</Note>
			);
		case "failed":
			return <Note>{`Could not look for servers on this network: ${section.message}`}</Note>;
		case "ok":
			return section.rows.length === 0 ? (
				<Note>
					No servers found yet. A server shows up here when it is running on the same Wi-Fi.
				</Note>
			) : (
				<FoundList rows={section.rows} onAdd={onAdd} onPair={onPair} />
			);
	}
}

/** The tailnet section, for a stored Tailscale API key: its servers, or why there are none. */
function TailnetBody({
	section,
	onAdd,
	onPair,
	onConnect,
}: {
	section: Exclude<TailnetSection, { kind: "not-connected" }>;
	onAdd: (row: FoundRow) => void;
	onPair: (row: FoundRow) => void;
	onConnect: () => void;
}) {
	switch (section.kind) {
		case "rejected":
			return (
				<Note link={{ label: "Add a new key", onPress: onConnect, after: " in Settings." }}>
					Tailscale rejected the API key. It may have expired or been revoked.
				</Note>
			);
		case "busy":
			return <Note>Tailscale is busy. The app will look again in a minute.</Note>;
		case "failed":
			return <Note>{section.message}</Note>;
		case "ok":
			if (section.rows.length > 0) {
				return <FoundList rows={section.rows} onAdd={onAdd} onPair={onPair} />;
			}
			if (section.looking) return null;
			return (
				<Note>
					{section.asked === 0
						? "No computers on your tailnet are online."
						: "No servers found on your tailnet. Each computer is asked at port 4040, where tailscale serve publishes mdxserve. If Tailscale is off on this phone, turn it on."}
				</Note>
			);
	}
}

/** A compact outlined action: an icon, then its label. */
function TopAction({
	icon,
	label,
	hint,
	onPress,
}: {
	icon: string;
	label: string;
	hint: string;
	onPress: () => void;
}) {
	return (
		<Pressable
			onPress={onPress}
			accessibilityLabel={label}
			accessibilityHint={hint}
			style={styles.topAction}
			className="rounded-full border border-border-strong px-3"
		>
			<Icon name={icon} size={18} className="text-text-heading" />
			<Text weight="semibold" numberOfLines={1}>
				{label}
			</Text>
		</Pressable>
	);
}

/**
 * Whether "Scan a code" and "Add manually" fit side by side in a window this wide at this text
 * size: each gets half the column less its icon and padding, and the longer label is about 100
 * points at the default size. Past that they stack, so a label is never cut.
 */
function actionsFit(windowWidth: number, fontScale: number): boolean {
	const column = Math.min(windowWidth - 32, 640);
	return (column - 10) / 2 - 50 >= 100 * fontScale;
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
	const { servers, addSample } = useServers();
	const [addingSample, setAddingSample] = useState(false);
	const sampleAdded = servers.some(isSampleServer);

	async function addTheSample() {
		setAddingSample(true);
		const result = await addSample();
		setAddingSample(false);
		if (result.kind === "error") {
			setError(result.message);
			return;
		}
		setError(undefined);
		// From the home screen, back to it: it now lists the sample's folders. In the Servers tab the
		// row says "Added", as a found server's does.
		if (routes.home === "/") router.dismissTo("/");
	}

	async function add(row: FoundRow) {
		const result = await found.add(row);
		setError(result.kind === "error" ? result.message : undefined);
		// A server in auth mode `open` is added by pairing with it.
		if (result.kind === "pair-open") router.push(pairOpenFor(routes, result.check));
	}

	// A server that needs pairing is added by pairing with it: say how, then scan its code.
	function pair(row: FoundRow) {
		router.push({ pathname: routes.pair, params: { name: row.name } });
	}

	const { width, fontScale } = useWindowDimensions();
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
				<View
					style={actionsFit(width, fontScale) ? styles.actions : styles.actionsStacked}
					testID="add-actions"
				>
					<TopAction
						icon="camera"
						label="Scan a code"
						hint="Scan the code mdxserve pair prints"
						onPress={() => router.push(routes.scan)}
					/>
					<TopAction
						icon="plus"
						label="Add manually"
						hint="Type or paste a server's address or pairing link"
						onPress={() => router.push(routes.addAddress)}
					/>
				</View>
				<View style={styles.section}>
					<SectionHeader title="On this network" looking={networkLooking} />
					<NetworkBody section={found.network} onAdd={(row) => void add(row)} onPair={pair} />
				</View>
				{found.tailnet.kind === "not-connected" ? null : (
					<View style={styles.section}>
						<SectionHeader title="On your tailnet" looking={tailnetLooking} />
						<TailnetBody
							section={found.tailnet}
							onAdd={(row) => void add(row)}
							onPair={pair}
							onConnect={() => router.push("/settings/tailscale")}
						/>
					</View>
				)}
				<View style={styles.section}>
					<SectionHeader title="No server yet?" looking={false} />
					<SampleRow added={sampleAdded} busy={addingSample} onAdd={() => void addTheSample()} />
				</View>
				{error === undefined ? null : (
					<Text tone="body" paragraph={true} accessibilityRole="alert">
						{error}
					</Text>
				)}
				{found.tailnet.kind === "not-connected" ? (
					<Note
						link={{
							label: "Connect Tailscale",
							onPress: () => router.push("/settings/tailscale"),
							after: " to find the servers on your tailnet from anywhere.",
						}}
					>
						Away from home?
					</Note>
				) : null}
			</View>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	screen: { paddingVertical: 16 },
	// Folded the screen is 382 pt wide beside the rail; unfolded the column stays readable.
	column: { gap: 20, width: "100%", maxWidth: 640, alignSelf: "center" },
	section: { gap: 8 },
	actions: { flexDirection: "row", gap: 10 },
	actionsStacked: { flexDirection: "column", gap: 10 },
	topAction: {
		flex: 1,
		minHeight: 44,
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "center",
		gap: 8,
	},
});
