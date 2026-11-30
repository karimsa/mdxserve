import { useLocalSearchParams } from "expo-router";
import { useContext, useEffect, useState } from "react";
import { Keyboard, StyleSheet } from "react-native";
import { SheetVerticalBarView } from "../modules/sheet-vertical-bar";
import { CommentsSheet } from "../src/comments/CommentsSheet";
import { CommentsLiftedContext } from "../src/comments/sheet";

/**
 * A document's comments, presented as a sheet over the tabs (app/_layout.tsx). `view` is the
 * key its document opened it under (src/comments/sheet.ts). Lifted to full height the sheet
 * covers a folded display's vertical bar, so it moves the status bar (the clock, Wi-Fi) to the
 * top; the document's own bar items stay in the vertical bar. Only the development build can
 * (modules/sheet-vertical-bar); elsewhere the bar is left to iOS. The keyboard lifts the sheet
 * to the top too, while a comment or reply is written, without iOS reporting a new height
 * (its selected detent stays the same), so the sheet counts as lifted while the keyboard is up.
 */
export default function Comments() {
	const { view } = useLocalSearchParams<{ view?: string }>();
	const keyboardUp = useKeyboardUp();
	const lifted = useContext(CommentsLiftedContext) || keyboardUp;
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

/** Whether the keyboard is up or on its way up, from the moment iOS says it will show. */
function useKeyboardUp(): boolean {
	const [up, setUp] = useState(() => Keyboard.isVisible());
	useEffect(() => {
		const shows = Keyboard.addListener("keyboardWillShow", () => setUp(true));
		const hides = Keyboard.addListener("keyboardWillHide", () => setUp(false));
		return () => {
			shows.remove();
			hides.remove();
		};
	}, []);
	return up;
}

const styles = StyleSheet.create({
	// Takes no room and no touches: only the sheet it sits in matters.
	marker: { position: "absolute", width: 0, height: 0 },
});
