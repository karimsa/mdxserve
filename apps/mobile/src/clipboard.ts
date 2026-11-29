import * as Clipboard from "expo-clipboard";
import type { CopyText } from "@mdxserve/ui/primitives/clipboard";

/** The system clipboard for the shared components' copy buttons (`ClipboardContext`). */
export const copyText: CopyText = async (text) => {
	await Clipboard.setStringAsync(text);
};

/** What the system clipboard holds as text (the gallery's selection check compares it with what was copied). */
export function readText(): Promise<string> {
	return Clipboard.getStringAsync();
}
