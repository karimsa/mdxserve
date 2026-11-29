import { Alert } from "react-native";
import { Pressable } from "@mdxserve/ui/primitives/Pressable";
import { Text } from "@mdxserve/ui/primitives/Text";
import { PLAIN_HTTP_EXPLANATION } from "./plain-http";

/** "Not encrypted", for a plain HTTP address; tapping it says what that means (A5). */
export function NotEncryptedBadge() {
	return (
		<Pressable
			onPress={() => Alert.alert("Not encrypted", PLAIN_HTTP_EXPLANATION)}
			accessibilityRole="button"
			accessibilityLabel="Not encrypted"
			accessibilityHint="Explains what plain HTTP means"
			className="self-start rounded-full border border-status-warn-fg px-2 py-0.5"
		>
			<Text size="sm" weight="semibold" tone="body">
				Not encrypted
			</Text>
		</Pressable>
	);
}
