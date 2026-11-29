import { ClipboardPasteButton, isPasteButtonAvailable } from "expo-clipboard";
import { StyleSheet } from "react-native";
import { useResolveClassNames } from "uniwind";
import { readText } from "../clipboard";
import { PillButton } from "../controls";

/**
 * Paste: the clipboard's text into a field, trimmed, and nothing else (no save). On iOS 16 and
 * later it is the system's paste control (UIPasteControl, from expo-clipboard), which reads the
 * clipboard without iOS asking "Allow Paste?": the reader's tap on it is the permission. Its
 * word, icon and size are the system's; its colours are ours. Where it is not available it is
 * an outlined pill that reads the clipboard itself, and iOS may ask first.
 */
export function PasteButton({ onPaste }: { onPaste: (text: string) => void }) {
	const { backgroundColor } = useResolveClassNames("bg-surface-card");
	const { color } = useResolveClassNames("text-text-heading");
	if (isPasteButtonAvailable) {
		return (
			<ClipboardPasteButton
				acceptedContentTypes={["plain-text"]}
				displayMode="labelOnly"
				cornerStyle="capsule"
				backgroundColor={typeof backgroundColor === "string" ? backgroundColor : null}
				foregroundColor={typeof color === "string" ? color : null}
				onPress={(data) => {
					if (data.type === "text") onPaste(data.text.trim());
				}}
				accessibilityLabel="Paste"
				style={styles.system}
				testID="paste-key"
			/>
		);
	}
	return (
		<PillButton
			label="Paste"
			tone="secondary"
			size="compact"
			onPress={() => {
				// A clipboard that cannot be read pastes nothing.
				void readText().then(
					(text) => onPaste(text.trim()),
					() => {},
				);
			}}
		/>
	);
}

const styles = StyleSheet.create({
	// The system control draws nothing without a size of its own.
	system: { width: 88, height: 44 },
});
