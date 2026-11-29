import { useSegments } from "expo-router";

/**
 * Where the screens that add a server live. They are in two stacks: the Servers tab's, and the
 * Library tab's, for the home screen before any server is added. Each screen opens the next one,
 * and goes back when done, in the stack it was opened in, so Back returns where the reader came
 * from (the gallery's fix, #123, is the same rule: a screen belongs to the tab it opens from).
 */
const IN_SERVERS = {
	home: "/servers",
	scan: "/servers/scan",
	add: "/servers/add",
	addAddress: "/servers/add-address",
	pair: "/servers/pair",
} as const;

const IN_LIBRARY = {
	home: "/",
	scan: "/scan",
	add: "/add",
	addAddress: "/add-address",
	pair: "/pair",
} as const;

export type AddRoutes = typeof IN_SERVERS | typeof IN_LIBRARY;

/** The add-a-server routes of the stack this screen is in. */
export function useAddRoutes(): AddRoutes {
	const segments: readonly string[] = useSegments();
	return segments.includes("(library)") ? IN_LIBRARY : IN_SERVERS;
}
