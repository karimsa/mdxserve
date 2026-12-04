import { NativeTabs } from "expo-router/native-tabs";
import { Platform } from "react-native";
import { useResolveClassNames } from "uniwind";

/**
 * The tab bar's colours on Android, from the theme: the page colour behind it, the accent for
 * the selected tab's icon and label on the soft accent indicator, and the muted text colour for
 * the others. Every label shows, selected or not. iOS draws its own bar and gets none of these.
 */
function useAndroidTabBarColours() {
	const bar = useResolveClassNames("bg-surface-page").backgroundColor;
	const indicator = useResolveClassNames("bg-surface-accent-soft").backgroundColor;
	const selected = useResolveClassNames("text-text-accent").color;
	const unselected = useResolveClassNames("text-text-muted").color;
	if (Platform.OS !== "android") return {};
	return {
		backgroundColor: bar,
		indicatorColor: indicator,
		rippleColor: indicator,
		iconColor: { default: unselected, selected },
		labelStyle: { default: { color: unselected }, selected: { color: selected } },
		labelVisibilityMode: "labeled",
	} as const;
}

/**
 * The app's sections as native tabs (UITabBarController on iOS). The system places them: in
 * the tab bar on a phone, and wherever iOS puts tab items beside a folded display's content.
 * Each tab has its own navigation stack. iOS shows SF Symbols; Android, which needs an image,
 * the same sections' lucide glyphs (assets/tabs/, rendered by `yarn mobile icon`).
 */
export default function TabsLayout() {
	return (
		<NativeTabs {...useAndroidTabBarColours()}>
			<NativeTabs.Trigger name="(library)">
				<NativeTabs.Trigger.Icon
					sf={{ default: "books.vertical", selected: "books.vertical.fill" }}
					src={require("../../assets/tabs/library.png")}
				/>
				<NativeTabs.Trigger.Label>Library</NativeTabs.Trigger.Label>
			</NativeTabs.Trigger>
			<NativeTabs.Trigger name="search">
				<NativeTabs.Trigger.Icon
					sf="magnifyingglass"
					src={require("../../assets/tabs/search.png")}
				/>
				<NativeTabs.Trigger.Label>Search</NativeTabs.Trigger.Label>
			</NativeTabs.Trigger>
			<NativeTabs.Trigger name="servers">
				<NativeTabs.Trigger.Icon sf="server.rack" src={require("../../assets/tabs/servers.png")} />
				<NativeTabs.Trigger.Label>Servers</NativeTabs.Trigger.Label>
			</NativeTabs.Trigger>
			<NativeTabs.Trigger name="settings">
				<NativeTabs.Trigger.Icon sf="gearshape" src={require("../../assets/tabs/settings.png")} />
				<NativeTabs.Trigger.Label>Settings</NativeTabs.Trigger.Label>
			</NativeTabs.Trigger>
		</NativeTabs>
	);
}
