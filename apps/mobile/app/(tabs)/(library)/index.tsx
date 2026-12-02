import { useQueries } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { useCallback, useRef } from "react";
import { RefreshControl, ScrollView, StyleSheet } from "react-native";
import { Pressable } from "@mdxserve/ui/primitives/Pressable";
import { Text } from "@mdxserve/ui/primitives/Text";
import { FirstOpen } from "../../../src/library/FirstOpen";
import { useHomeDiscovery } from "../../../src/library/use-home-discovery";
import { LibraryRowView } from "../../../src/library/LibraryRowView";
import { pathSegments } from "../../../src/library/paths";
import { AnimatedList, AnimatedRow } from "../../../src/library/ListMotion";
import { firstAnswersIn, libraryRows, type Root, type RootsState } from "../../../src/library/rows";
import type { SavedServer } from "../../../src/servers/store";
import { usePairOnFirstContact } from "../../../src/servers/NeedsPairing";
import { useServerQueryOptions } from "../../../src/servers/server-query";
import { useServers } from "../../../src/servers/ServersProvider";
import { usePullToRefresh } from "../../../src/pull-to-refresh";
import { useSideInsets } from "../../../src/side-insets";
import { isSampleServer } from "../../../src/sample-server/identity";

/**
 * Every server's roots in one list, each labelled with its server (R1). Each server
 * is asked with `listRoots` at the same time; one that cannot be reached is one row saying so,
 * and the rest still load (R5).
 */
export default function Library() {
	const router = useRouter();
	const { loaded, servers } = useServers();
	const serverQuery = useServerQueryOptions();
	const sideInsets = useSideInsets();
	// While no server is saved: look for one, and open Add a server when one answers.
	const discovery = useHomeDiscovery();
	const results = useQueries({
		queries: servers.map((server) =>
			serverQuery(server, "listRoots", {}, (client) => client.listRoots.query()),
		),
	});
	// A server in auth mode `open` this phone never paired with pairs on its own from here too.
	usePairOnFirstContact(results.map((result) => result.error));
	const states = results.map((result): RootsState => {
		// An error first: a refetch that failed keeps the last roots in `data`, and they are stale.
		if (result.error) return { kind: "failed", message: result.error.message };
		if (result.data) return { kind: "ok", roots: result.data.roots };
		return { kind: "loading" };
	});
	const rows = libraryRows(servers, states);
	// Once every server has answered once, rows animate from then on.
	const everSettled = useRef(false);
	if (firstAnswersIn(loaded, states)) everSettled.current = true;
	const settled = everSettled.current;
	const openRoot = (server: SavedServer, root: Root) =>
		router.push({
			pathname: "/s/[serverId]/browse/[...path]",
			params: { serverId: server.id, path: pathSegments(root.dir) },
		});
	const pull = usePullToRefresh(
		useCallback(() => Promise.all(results.map((result) => result.refetch())), [results]),
	);
	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			contentContainerStyle={[styles.screen, sideInsets]}
			refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />}
			testID="library-content"
		>
			<Stack.Screen options={{ title: "Library" }} />
			{loaded && servers.length === 0 ? (
				<FirstOpen
					onScan={() => {
						discovery.interact();
						router.push("/scan");
					}}
					onAddAnotherWay={() => {
						discovery.interact();
						router.push("/add");
					}}
					onTrySample={() => {
						discovery.interact();
						router.push("/add");
					}}
				/>
			) : null}
			{/* Rows animate only once every server has answered once, so the first answers do
			    not slide in; after that a re-sort, a refresh or a server coming and going does. */}
			{settled ? (
				<AnimatedList>
					{rows.map((row) => (
						<AnimatedRow key={row.key}>
							<LibraryRowView row={row} onOpen={openRoot} />
						</AnimatedRow>
					))}
				</AnimatedList>
			) : (
				rows.map((row) => <LibraryRowView key={row.key} row={row} onOpen={openRoot} />)
			)}
			{/* C2: while the sample is the only server, the way to a real one stays in sight. */}
			{servers.length === 1 && isSampleServer(servers[0]) ? (
				<Pressable
					role="link"
					onPress={() => router.push("/add")}
					accessibilityLabel="This is the sample server. To read your own documents, add your server."
					accessibilityHint="Opens Add a server"
					style={styles.note}
					className="min-h-[44px] justify-center"
				>
					<Text size="sm" tone="muted" paragraph={true}>
						This is the sample server. To read your own documents,{" "}
						<Text size="sm" weight="semibold" tone="accent">
							add your server
						</Text>
						.
					</Text>
				</Pressable>
			) : null}
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	screen: { paddingVertical: 16 },
	note: { marginTop: 8 },
});
