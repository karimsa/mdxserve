import { StyleSheet, View } from "react-native";
import { Icon } from "@mdxserve/ui/primitives/Icon";
import { Text } from "@mdxserve/ui/primitives/Text";
import { PillButton } from "../controls";
import { Card } from "../discovery/FoundCard";
import { SAMPLE_SERVER_NAME } from "./identity";

/**
 * Add a server's sample server row, in the found servers' card style: what it is, and Add, or
 * "Added" once it is in the list (B1).
 */
export function SampleRow({
	added,
	busy,
	onAdd,
}: {
	added: boolean;
	busy: boolean;
	onAdd: () => void;
}) {
	return (
		<Card>
			<View style={styles.row} accessible={added}>
				<View className="h-9 w-9 items-center justify-center rounded-[10px] border border-border-default bg-surface-sunken">
					<Icon name="smartphone" size={18} className="text-text-accent" />
				</View>
				<View style={styles.grow}>
					<Text weight="semibold" numberOfLines={1}>
						{SAMPLE_SERVER_NAME}
					</Text>
					<Text size="sm" tone="muted">
						Example documents that come with the app
					</Text>
				</View>
				{added ? (
					<Text size="sm" weight="semibold" tone="muted">
						Added
					</Text>
				) : (
					<PillButton
						label="Add"
						size="compact"
						busy={busy}
						onPress={onAdd}
						accessibilityLabel={`Add ${SAMPLE_SERVER_NAME}`}
						accessibilityHint="Adds example documents that come with the app; nothing leaves this phone"
					/>
				)}
			</View>
		</Card>
	);
}

const styles = StyleSheet.create({
	row: {
		flexDirection: "row",
		alignItems: "center",
		gap: 12,
		paddingHorizontal: 14,
		paddingVertical: 12,
	},
	grow: { flex: 1, minWidth: 0, gap: 2 },
});
