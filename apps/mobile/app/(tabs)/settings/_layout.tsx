import { Stack } from "expo-router";
import { WORDMARK_HEADER_ON_GLASS } from "../../../src/header";

/**
 * The categories list is always under a category's screen, also when one is opened from
 * another tab (Add a server's "Connect Tailscale in Settings"), so Back returns to the list.
 */
export const unstable_settings = { initialRouteName: "index" };

/** The tab's own navigation stack, under the same wordmark header as every tab. */
export default function TabStack() {
	return <Stack screenOptions={WORDMARK_HEADER_ON_GLASS} />;
}
