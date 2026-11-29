import { useIsFocused, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AccessibilityInfo } from "react-native";
import { useAppActive } from "../discovery/use-app-active";
import { useFoundServers } from "../discovery/use-found-servers";
import { useServers } from "../servers/ServersProvider";
import { homeDiscovery, HOME_DISCOVERY_START, type HomeDiscoveryEvent } from "./home-discovery";

/** What VoiceOver says when the home screen opens Add a server without a tap. */
const FOUND_ANNOUNCEMENT = "Found a server. Choose it to add it.";

/**
 * While the empty home screen is on view, look for servers as Add a server does (Bonjour and
 * the tailnet, sharing their browse and checks), and open Add a server, pushed like a tap would,
 * as soon as one answers as mdxserve. The rule is `homeDiscovery`'s. Returns what a tap on the
 * home screen calls, so the reader's choice wins over a later find.
 */
export function useHomeDiscovery(): { interact: () => void } {
	const router = useRouter();
	const { loaded, servers } = useServers();
	const focused = useIsFocused();
	const appActive = useAppActive();
	const state = useRef(HOME_DISCOVERY_START);
	const [scanning, setScanning] = useState(state.current.scanning);

	const dispatch = useCallback(
		(event: HomeDiscoveryEvent) => {
			const result = homeDiscovery(state.current, event);
			state.current = result.state;
			setScanning(result.state.scanning);
			if (result.jump) {
				AccessibilityInfo.announceForAccessibility(FOUND_ANNOUNCEMENT);
				router.push("/add");
			}
		},
		[router],
	);

	useEffect(() => dispatch({ kind: focused ? "focus" : "blur" }), [focused, dispatch]);
	const empty = servers.length === 0;
	useEffect(() => {
		if (loaded) dispatch({ kind: "servers", empty });
	}, [loaded, empty, dispatch]);

	// What the state machine says, and what is known this render: the list and the focus may
	// have changed before the machine heard of it.
	const found = useFoundServers(scanning && loaded && empty && focused && appActive);
	const rows = [
		...(found.network.kind === "ok" ? found.network.rows : []),
		...(found.tailnet.kind === "ok" ? found.tailnet.rows : []),
	];
	// A hit is a server that answered as mdxserve, not an advert or a device that never did.
	const hits = rows.filter((row) => row.status.kind === "addable").length;
	useEffect(() => {
		if (scanning) dispatch({ kind: "hits", count: hits });
	}, [hits, scanning, dispatch]);

	return { interact: useCallback(() => dispatch({ kind: "interact" }), [dispatch]) };
}
