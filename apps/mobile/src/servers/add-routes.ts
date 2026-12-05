import { useSegments } from "expo-router";
import type { ConfirmedCandidate } from "./candidate";
import { displayName, type SavedServer } from "./store";

/**
 * Where the screens that add a server live. They are in two stacks: the Servers tab's, and the
 * Library tab's, for the home screen before any server is added. Each screen opens the next one,
 * and goes back when done, in the stack it was opened in, so Back returns where the reader came
 * from (#123 fixed the same for the component gallery, since replaced by the sample server's
 * Developer checks: a screen belongs to the tab it opens from).
 */
const IN_SERVERS = {
	home: "/servers",
	scan: "/servers/scan",
	add: "/servers/add",
	addAddress: "/servers/add-address",
	pair: "/servers/pair",
	pairOpen: "/servers/pair-open",
} as const;

const IN_LIBRARY = {
	home: "/",
	scan: "/scan",
	add: "/add",
	addAddress: "/add-address",
	pair: "/pair",
	pairOpen: "/pair-open",
} as const;

export type AddRoutes = typeof IN_SERVERS | typeof IN_LIBRARY;

/** The add-a-server routes of the stack this screen is in. */
export function useAddRoutes(): AddRoutes {
	const segments: readonly string[] = useSegments();
	return segments.includes("(library)") ? IN_LIBRARY : IN_SERVERS;
}

/**
 * The route that pairs with an `open` server a check confirmed (`pair-open`): its id and name,
 * and the address that answered, with where that came from, since it is not saved yet.
 */
export function pairOpenFor(routes: AddRoutes, check: ConfirmedCandidate) {
	const [answered] = check.answered;
	return {
		pathname: routes.pairOpen,
		params: {
			serverId: check.info.id,
			name: check.info.name,
			origin: answered?.url ?? "",
			source: answered?.source ?? "manual",
		},
	};
}

/** The route that pairs this phone again with a saved `open` server: its addresses are known. */
export function pairOpenForSaved(routes: AddRoutes, server: SavedServer) {
	return { pathname: routes.pairOpen, params: { serverId: server.id, name: displayName(server) } };
}
