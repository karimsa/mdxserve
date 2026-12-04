import type { ComponentProps } from "react";
import type { Stack } from "expo-router";
import { Platform, type ImageSourcePropType } from "react-native";
import { useResolveClassNames } from "uniwind";

type ToolbarIcon = NonNullable<ComponentProps<typeof Stack.Toolbar.Button>["icon"]>;
type SFSymbol = Extract<ToolbarIcon, string>;

/**
 * The lucide glyphs a header's toolbar items draw on Android, where `Stack.Toolbar` takes an
 * image and no SF Symbol: white PNGs that `yarn mobile icon` renders (scripts/render-icon.mjs)
 * and the toolbar tints.
 */
const GLYPHS = {
	plus: require("../assets/toolbar/plus.png") as ImageSourcePropType,
	minus: require("../assets/toolbar/minus.png") as ImageSourcePropType,
	x: require("../assets/toolbar/x.png") as ImageSourcePropType,
	scan: require("../assets/toolbar/scan.png") as ImageSourcePropType,
	list: require("../assets/toolbar/list.png") as ImageSourcePropType,
	"list-filter": require("../assets/toolbar/list-filter.png") as ImageSourcePropType,
	"message-square-text":
		require("../assets/toolbar/message-square-text.png") as ImageSourcePropType,
	"arrow-down": require("../assets/toolbar/arrow-down.png") as ImageSourcePropType,
	"arrow-up": require("../assets/toolbar/arrow-up.png") as ImageSourcePropType,
	"arrow-right": require("../assets/toolbar/arrow-right.png") as ImageSourcePropType,
	"arrow-left": require("../assets/toolbar/arrow-left.png") as ImageSourcePropType,
};

/** A toolbar item's `icon`: the SF Symbol on iOS, the lucide glyph's image elsewhere. */
export function toolbarIcon(symbol: SFSymbol, glyph: keyof typeof GLYPHS): ToolbarIcon {
	return Platform.OS === "ios" ? symbol : GLYPHS[glyph];
}

/**
 * A `Stack.Toolbar`'s colours on Android, from the theme rather than Material's dynamic ones:
 * items in the heading colour, a menu's list on the raised surface, and each item's round
 * container in `bar`, the colour of the header it sits on, so none shows. iOS draws its own bar
 * items and gets none of these.
 */
export function useToolbarColours(bar: "bg-surface-page" | "bg-diagram-bg" = "bg-surface-page") {
	const tint = useResolveClassNames("text-text-heading").color;
	const menu = useResolveClassNames("bg-surface-raised").backgroundColor;
	const container = useResolveClassNames(bar).backgroundColor;
	if (Platform.OS !== "android") return {};
	return { tintColor: tint, backgroundColor: menu, buttonContainerColor: container };
}
