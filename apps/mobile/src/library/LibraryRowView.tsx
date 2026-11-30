import { ActivityIndicator, View } from "react-native";
import { gitBranchLabel } from "@mdxserve/client/format";
import { Icon } from "@mdxserve/ui/primitives/Icon";
import { Pressable } from "@mdxserve/ui/primitives/Pressable";
import { Text } from "@mdxserve/ui/primitives/Text";
import { displayName, type KnownServer } from "../servers/store";
import type { LibraryRow, Root } from "./rows";

/** One Library row: a folder with its server's name beside it, or a server's state. */
export function LibraryRowView({
	row,
	onOpen,
}: {
	row: LibraryRow;
	onOpen: (server: KnownServer, root: Root) => void;
}) {
	const server = displayName(row.server);
	if (row.kind === "root") {
		const branch = row.root.gitBranch ? gitBranchLabel(row.root.gitBranch) : null;
		return (
			<Pressable
				onPress={() => onOpen(row.server, row.root)}
				accessibilityLabel={`${row.root.name} on ${server}${branch ? `, ${branch.spoken}` : ""}`}
				className="flex-row items-center gap-3 border-b border-border-subtle py-3"
			>
				<Icon name="folder" size="md" className="text-text-accent" />
				<View className="flex-1">
					<Text weight="semibold">{row.root.name}</Text>
					{/* One line: the server, then the branch, which gives way in its middle first. */}
					<View className="flex-row items-center">
						<Text size="sm" tone="muted" numberOfLines={1} className="shrink">
							{server}
						</Text>
						{branch ? (
							<>
								<Text size="sm" tone="muted" className="px-1.5">
									·
								</Text>
								<Icon name={branch.icon} size="sm" className="mr-1 text-text-muted" />
								<Text
									size="sm"
									tone="muted"
									numberOfLines={1}
									ellipsizeMode="middle"
									className="shrink"
									testID="library-root-branch"
								>
									{branch.text}
								</Text>
							</>
						) : null}
					</View>
				</View>
				<Icon name="chevron-right" size="sm" className="text-text-subtle" />
			</Pressable>
		);
	}
	return (
		<View className="flex-row items-center gap-3 border-b border-border-subtle py-3">
			{row.kind === "loading" ? (
				<ActivityIndicator size="small" />
			) : (
				<Icon name="cloud-off" size="md" className="text-text-subtle" />
			)}
			<View className="flex-1">
				<Text weight="semibold">{server}</Text>
				<Text size="sm" tone="muted">
					{row.kind === "loading" ? "Loading folders…" : row.message}
				</Text>
			</View>
		</View>
	);
}
