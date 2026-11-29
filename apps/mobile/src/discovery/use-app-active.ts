import { useEffect, useState } from "react";
import { AppState } from "react-native";

/**
 * Whether the app is in the foreground, so the network is only browsed while it is seen. Only
 * `background` stops it: `inactive` is the app switcher, Control Centre or a system prompt (the
 * Local Network or camera permission) over a screen that is still in view, and the browse
 * carries on under it.
 */
export function useAppActive(): boolean {
	const [active, setActive] = useState(AppState.currentState !== "background");
	useEffect(() => {
		const subscription = AppState.addEventListener("change", (status) =>
			setActive(status !== "background"),
		);
		return () => subscription.remove();
	}, []);
	return active;
}
