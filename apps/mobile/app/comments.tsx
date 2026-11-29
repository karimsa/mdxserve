import { useLocalSearchParams } from "expo-router";
import { useContext } from "react";
import { StyleSheet } from "react-native";
import { SheetVerticalBarView } from "../modules/sheet-vertical-bar";
import { CommentsSheet } from "../src/comments/CommentsSheet";
import { CommentsLiftedContext } from "../src/comments/sheet";

/**
 * A document's comments, presented as a sheet over the tabs (app/_layout.tsx). `view` is the
 * key its document opened it under (src/comments/sheet.ts). Lifted to full height the sheet
 * covers a folded display's vertical bar, so it moves the status bar (the clock, Wi-Fi) to the
 * top; the document's own bar items stay in the vertical bar. Only the development build can
 * (modules/sheet-vertical-bar); elsewhere the bar is left to iOS.
 */
export default function Comments() {
	const { view } = useLocalSearchParams<{ view?: string }>();
	const lifted = useContext(CommentsLiftedContext);
	return (
		<>
			<CommentsSheet viewKey={view ?? ""} />
			{SheetVerticalBarView === null ? null : (
				<SheetVerticalBarView
					behavior={lifted ? "disabled" : "automatic"}
					pointerEvents="none"
					style={styles.marker}
				/>
			)}
		</>
	);
}

const styles = StyleSheet.create({
	// Takes no room and no touches: only the sheet it sits in matters.
	marker: { position: "absolute", width: 0, height: 0 },
});
