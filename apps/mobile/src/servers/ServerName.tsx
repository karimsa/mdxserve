import { StyleSheet, View } from "react-native";
import type { GitBranch } from "@karimsa/mdxserve/src/roots/git-branch";
import { gitBranchLabel } from "@mdxserve/client/format";
import { BranchBadge } from "@mdxserve/ui/primitives/BranchBadge";
import { Text } from "@mdxserve/ui/primitives/Text";

/**
 * The server a screen belongs to, for the trailing edge of its header (inside a
 * `Stack.Toolbar.View` with `hidesSharedBackground`, so it is plain text, not a bubble).
 * One line, cut at the end when long. With `branch`, the root's git branch follows it as a
 * badge in the same custom view, so the two always sit together: a folded display moves only
 * symbol items into its vertical bar and leaves this one across the top.
 */
export function ServerName({ name, branch }: { name: string; branch?: GitBranch }) {
	const text = (
		<Text
			size="sm"
			weight="semibold"
			tone="muted"
			numberOfLines={1}
			style={styles.name}
			testID="header-server-name"
		>
			{name}
		</Text>
	);
	if (!branch) return text;
	const label = gitBranchLabel(branch);
	return (
		<View
			style={styles.row}
			accessible={true}
			accessibilityLabel={`${name}, ${label.spoken}`}
			testID="header-server"
		>
			{text}
			<View style={styles.badge}>
				<BranchBadge tone={label.tone} icon={label.icon} text={label.text} testID="header-branch" />
			</View>
		</View>
	);
}

const styles = StyleSheet.create({
	name: { maxWidth: 180 },
	row: { flexDirection: "row", alignItems: "center", gap: 6 },
	badge: { maxWidth: 200 },
});
