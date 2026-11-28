import { useEffect, useState } from "react";
import { AppState } from "react-native";

/** Whether the app is in the foreground, so the network is only browsed while it is seen. */
export function useAppActive(): boolean {
	const [active, setActive] = useState(AppState.currentState !== "background");
	useEffect(() => {
		const subscription = AppState.addEventListener("change", (status) =>
			setActive(status === "active"),
		);
		return () => subscription.remove();
	}, []);
	return active;
}
