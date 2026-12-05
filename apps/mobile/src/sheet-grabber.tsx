import { Platform, View } from "react-native";

/**
 * The grabber at the top of a sheet (the comments and the Contents sheet) on Android, where
 * react-native-screens draws none (`sheetGrabberVisible` is iOS only) though the sheet moves
 * between its heights when dragged by its top. Material's drag handle, 32 by 4 dp, in the theme's
 * subtle text colour; it only shows where to drag, the sheet itself takes the drag. It sits 14 dp
 * down, below the sheet's top 12 dp, from which a drag does not start, and floats over the
 * content, taking no room, so the sheet's content lays out as before. iOS
 * draws its own (`glassSheetOptions`), so there it is nothing.
 */
export function SheetGrabber() {
	if (Platform.OS !== "android") return null;
	return (
		<View
			pointerEvents="none"
			importantForAccessibility="no-hide-descendants"
			className="absolute inset-x-0 top-3.5 items-center"
			testID="sheet-grabber"
		>
			<View className="h-1 w-8 rounded-full bg-text-subtle opacity-60" />
		</View>
	);
}
