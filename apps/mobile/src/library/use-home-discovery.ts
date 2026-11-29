import { useQueryClient } from "@tanstack/react-query";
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
	const looking = scanning && loaded && empty && focused && appActive;
	const found = useFoundServers(looking);
	// Each time it starts looking, every found server is asked again, and only answers from now
	// count: a server confirmed before the network dropped, kept on screen, is not a hit.
	const queryClient = useQueryClient();
	const [since, setSince] = useState(Number.POSITIVE_INFINITY);
	useEffect(() => {
		if (!looking) return;
		setSince(Date.now());
		void queryClient.invalidateQueries({ queryKey: ["found-check"] });
	}, [looking, queryClient]);
	// A hit is a server that answered as mdxserve, not an advert or a device that never did.
	const hits = found.confirmedSince(since);
	useEffect(() => {
		if (scanning) dispatch({ kind: "hits", count: hits });
	}, [hits, scanning, dispatch]);

	return { interact: useCallback(() => dispatch({ kind: "interact" }), [dispatch]) };
}
