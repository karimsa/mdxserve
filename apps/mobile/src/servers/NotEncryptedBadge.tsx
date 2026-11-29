import { Alert, StyleSheet } from "react-native";
import { Icon } from "@mdxserve/ui/primitives/Icon";
import { Pressable } from "@mdxserve/ui/primitives/Pressable";
import { Text } from "@mdxserve/ui/primitives/Text";
import { PLAIN_HTTP_EXPLANATION } from "./plain-http";

/** Extra touch area around the one-line warning, so it is a 44 point target. */
const HIT_SLOP = { top: 12, bottom: 12, left: 8, right: 8 };

/**
 * "Not encrypted" for a plain HTTP address, as one line under it: an open padlock (decoration)
 * and the words in the warning colour. Tapping it says what that means (A5). An encrypted
 * address shows nothing.
 */
export function NotEncryptedBadge() {
	return (
		<Pressable
			onPress={() => Alert.alert("Not encrypted", PLAIN_HTTP_EXPLANATION)}
			accessibilityRole="button"
			accessibilityLabel="Not encrypted"
			accessibilityHint="Explains what plain HTTP means"
			hitSlop={HIT_SLOP}
			style={styles.line}
		>
			<Icon name="lock-open" size={13} className="text-status-warn-fg" />
			<Text size="sm" className="text-status-warn-fg">
				Not encrypted
			</Text>
		</Pressable>
	);
}

const styles = StyleSheet.create({
	line: { flexDirection: "row", alignItems: "center", gap: 5, alignSelf: "flex-start" },
});
