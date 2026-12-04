import { Platform } from "react-native";
import { useResolveClassNames } from "uniwind";

/**
 * A text field's placeholder colour where the system's would go wrong: Android fixes a field's
 * hint colour when the field is made, so one made in the light appearance kept a dark hint on
 * the dark field. There the theme's subtle text colour, which follows the appearance; iOS keeps
 * its own placeholder colour (undefined).
 */
export function usePlaceholderColour(): string | undefined {
	const { color } = useResolveClassNames("text-text-subtle");
	return Platform.OS === "android" && typeof color === "string" ? color : undefined;
}
