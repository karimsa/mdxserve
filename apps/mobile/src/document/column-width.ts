import { createContext, useContext } from "react";
import { useWindowDimensions } from "react-native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { SIDE_GUTTER } from "../side-insets";

/**
 * The width of the document's text column, in points, as the document screen measured it (or
 * reckoned it before its first layout). An image inside a line of text sizes itself from it in
 * numbers: iOS lays an inline view out without honouring a percentage width.
 */
export const ColumnWidthContext = createContext<number | null>(null);

/**
 * The text column's width: the document screen's, else the window's inside the side insets
 * (`useSideInsets`), read without requiring a safe area provider.
 */
export function useColumnWidth(): number {
	const measured = useContext(ColumnWidthContext);
	const { width } = useWindowDimensions();
	const insets = useContext(SafeAreaInsetsContext);
	return (
		measured ?? Math.max(0, width - 2 * SIDE_GUTTER - (insets?.left ?? 0) - (insets?.right ?? 0))
	);
}
