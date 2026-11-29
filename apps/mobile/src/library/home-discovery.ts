/**
 * When the first-open home screen leaves for the servers it found (Add a server), as a pure
 * state machine so the rule can be tested on its own:
 *
 * - It looks only while the home screen is focused and no server is saved, and only until it
 *   has jumped or the reader tapped something there (a tap wins over a late hit).
 * - It jumps on the first confirmed server, at most once per appearance of the empty home: the
 *   app's start, or the list becoming empty again after it held a server. Back from Add a server
 *   finds it disarmed, so it stays put.
 */
export interface HomeDiscoveryState {
	/** It may still jump in this appearance. */
	armed: boolean;
	focused: boolean;
	empty: boolean;
	/** It looks for servers now: armed, focused and empty. */
	scanning: boolean;
}

export type HomeDiscoveryEvent =
	| { kind: "focus" }
	| { kind: "blur" }
	/** The reader tapped Scan the pairing code or Add another way. */
	| { kind: "interact" }
	/** Whether the saved list is empty now. */
	| { kind: "servers"; empty: boolean }
	/** How many found servers answered as mdxserve (confirmed, not saved). */
	| { kind: "hits"; count: number };

function settle(state: Omit<HomeDiscoveryState, "scanning">): HomeDiscoveryState {
	return { ...state, scanning: state.armed && state.focused && state.empty };
}

/** The home screen on the app's start: focused, empty and armed. */
export const HOME_DISCOVERY_START: HomeDiscoveryState = settle({
	armed: true,
	focused: true,
	empty: true,
});

export function homeDiscovery(
	state: HomeDiscoveryState,
	event: HomeDiscoveryEvent,
): { state: HomeDiscoveryState; jump: boolean } {
	switch (event.kind) {
		case "focus":
			return { state: settle({ ...state, focused: true }), jump: false };
		case "blur":
			return { state: settle({ ...state, focused: false }), jump: false };
		case "interact":
			return { state: settle({ ...state, armed: false }), jump: false };
		case "servers": {
			// Emptied after holding a server: a new appearance of the empty home.
			const armed = event.empty && !state.empty ? true : state.armed;
			return { state: settle({ ...state, empty: event.empty, armed }), jump: false };
		}
		case "hits":
			if (!state.scanning || event.count === 0) return { state, jump: false };
			return { state: settle({ ...state, armed: false }), jump: true };
	}
}
