import { useQuery } from "@tanstack/react-query";
import { Stack, useLocalSearchParams } from "expo-router";
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { gitBranchLabel } from "@mdxserve/client/format";
import { sortListingEntries } from "@mdxserve/client/listing-sort";
import { BranchBadge } from "@mdxserve/ui/primitives/BranchBadge";
import { Heading, Text } from "@mdxserve/ui/primitives/Text";
import { entryLabel, FolderEntryRow } from "../../../../../../src/library/FolderEntryRow";
import { useListingSort } from "../../../../../../src/library/ListingSortProvider";
import { useBranchInBar, useRootBranch } from "../../../../../../src/library/root-branch";
import { SortButton } from "../../../../../../src/library/SortButton";
import { AnimatedList, AnimatedRow } from "../../../../../../src/library/ListMotion";
import { ServerName } from "../../../../../../src/servers/ServerName";
import {
	baseName,
	childPath,
	pathFromSegments,
	pathSegments,
} from "../../../../../../src/library/paths";
import { useMoveToTrash } from "../../../../../../src/library/trash";
import { useServerQueryOptions } from "../../../../../../src/servers/server-query";
import { NeedsPairing } from "../../../../../../src/servers/NeedsPairing";
import { NeedsPairingError } from "../../../../../../src/servers/server-query";
import { useServers } from "../../../../../../src/servers/ServersProvider";
import { displayName, type SavedServer } from "../../../../../../src/servers/store";
import { usePullToRefresh } from "../../../../../../src/pull-to-refresh";
import { useSideInsets } from "../../../../../../src/side-insets";

/** One folder on one server, from `getFolderListing`: its folders, documents and other files (R2). */
export default function Folder() {
	const { serverId, path } = useLocalSearchParams<{ serverId: string; path: string[] }>();
	const dir = pathFromSegments(path);
	const { servers } = useServers();
	const server = servers.find((candidate) => candidate.id === serverId);
	const sideInsets = useSideInsets();
	if (!server) {
		return (
			// A scroll view, so the text starts below the translucent header.
			<ScrollView
				contentInsetAdjustmentBehavior="automatic"
				contentContainerStyle={[styles.screen, sideInsets]}
			>
				<Stack.Screen options={{ title: "Folder" }} />
				<Text tone="muted">This server is no longer in the list.</Text>
			</ScrollView>
		);
	}
	return <FolderListing server={server} dir={dir} />;
}

function FolderListing({ server, dir }: { server: SavedServer; dir: string }) {
	const { sort, setSort, saving, problem } = useListingSort();
	const serverQuery = useServerQueryOptions();
	const sideInsets = useSideInsets();
	const listing = useQuery(
		serverQuery(server, "getFolderListing", { path: dir }, (client, input) =>
			client.getFolderListing.query(input),
		),
	);
	const trash = useMoveToTrash(server, dir);
	const pull = usePullToRefresh(listing.refetch);
	const entries = listing.data ? sortListingEntries(listing.data.entries, sort) : undefined;
	const name = baseName(dir);
	const branch = useRootBranch(server, dir);
	const branchLabel = branch ? gitBranchLabel(branch) : undefined;
	const branchInBar = useBranchInBar();
	return (
		<ScrollView
			contentInsetAdjustmentBehavior="automatic"
			contentContainerStyle={[styles.screen, sideInsets]}
			refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />}
			testID="folder-content"
		>
			<Stack.Screen options={{ title: name }} />
			{/* The server's name ends the header, as plain text, with the root's branch beside it
			    when the window is wide; narrower, the branch is under the title. */}
			<Stack.Toolbar placement="right">
				<Stack.Toolbar.View hidesSharedBackground={true}>
					<ServerName name={displayName(server)} branch={branchInBar ? branch : undefined} />
				</Stack.Toolbar.View>
			</Stack.Toolbar>
			{/* The title, cut at the end before it reaches Sort, which ends the row. */}
			<View className="flex-row items-center gap-2">
				<View className="min-w-0 flex-1">
					<Heading level={2} numberOfLines={1}>
						{name}
					</Heading>
				</View>
				<SortButton sort={sort} onChange={setSort} />
			</View>
			{/* The path, cut at its start when long; the server is named in the header. */}
			<View className="flex-row items-center gap-1.5">
				<Text
					size="sm"
					tone="muted"
					numberOfLines={1}
					ellipsizeMode="head"
					testID="folder-path"
					className="shrink"
				>
					{dir}
				</Text>
				{branchLabel && !branchInBar ? (
					<BranchBadge
						tone={branchLabel.tone}
						icon={branchLabel.icon}
						text={branchLabel.text}
						testID="folder-branch"
					/>
				) : null}
			</View>
			{problem === undefined ? (
				saving ? (
					<Text size="sm" tone="muted">
						Saving the sort order…
					</Text>
				) : null
			) : (
				<Text size="sm" accessibilityRole="alert">
					{problem}
				</Text>
			)}
			{listing.isPending ? (
				<View style={styles.state}>
					<ActivityIndicator size="small" />
				</View>
			) : null}
			{listing.error instanceof NeedsPairingError ? (
				<NeedsPairing error={listing.error} />
			) : listing.error ? (
				<Text tone="body" paragraph={true}>
					{listing.error.message}
				</Text>
			) : null}
			{entries?.length === 0 ? (
				<Text tone="muted" paragraph={true}>
					This folder is empty.
				</Text>
			) : null}
			{/* Mounted with the first answer, so opening a folder does not animate; a re-sort, a
			    refresh or a refetch that finds the folder changed does. Keys are the entries' paths. */}
			{entries ? (
				<AnimatedList>
					{entries.map((entry) => {
						const path = childPath(dir, entry.name);
						return (
							<AnimatedRow key={path}>
								<FolderEntryRow
									entry={entry}
									href={{
										pathname: entry.isDir
											? "/s/[serverId]/browse/[...path]"
											: "/s/[serverId]/doc/[...path]",
										params: { serverId: server.id, path: pathSegments(path) },
									}}
									onTrash={
										trash.available
											? () => trash.confirm(path, entry.name, entryLabel(entry))
											: undefined
									}
									trashing={trash.pending.has(path)}
								/>
							</AnimatedRow>
						);
					})}
				</AnimatedList>
			) : null}
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	screen: { gap: 4, paddingVertical: 16 },
	state: { paddingVertical: 24 },
});
