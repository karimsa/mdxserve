import { useQuery } from "@tanstack/react-query";
import { useWindowDimensions } from "react-native";
import { useServerQueryOptions } from "../servers/server-query";
import type { SavedServer } from "../servers/store";
import { WIDE_WINDOW } from "../vertical-bar";
import { pathSegments } from "./paths";
import type { Root } from "./rows";

/** How long a screen inside a root trusts the roots it was given before asking again. */
const ROOTS_FRESH_MS = 5 * 60 * 1000;

const NO_ROOTS: { roots: Root[] } = { roots: [] };

/** The mounted root `path` lies in (the deepest, should two nest), compared segment by segment. */
function rootContaining(roots: readonly Root[], path: string): Root | undefined {
	const target = pathSegments(path);
	let best: Root | undefined;
	let bestDepth = -1;
	for (const root of roots) {
		const segments = pathSegments(root.dir);
		if (segments.length > target.length || segments.length <= bestDepth) continue;
		if (segments.every((segment, index) => segment === target[index])) {
			best = root;
			bestDepth = segments.length;
		}
	}
	return best;
}

/**
 * The git branch of the root `path` lies in, from the same `listRoots` query the Library holds,
 * so a screen inside a root adds no request of its own while the Library's answer is fresh.
 * Undefined outside a repository, from an older server, or before the roots are known.
 */
export function useRootBranch(server: SavedServer | undefined, path: string) {
	const serverQuery = useServerQueryOptions();
	const roots = useQuery(
		server
			? {
					...serverQuery(server, "listRoots", {}, (client) => client.listRoots.query()),
					staleTime: ROOTS_FRESH_MS,
				}
			: {
					queryKey: ["no-server", "listRoots", {}] as const,
					queryFn: async () => NO_ROOTS,
					enabled: false,
				},
	);
	return roots.data ? rootContaining(roots.data.roots, path)?.gitBranch : undefined;
}

/**
 * Whether the window is wide enough (an unfolded iPhone Duo) for the branch's badge to sit in
 * the bar beside the server's name. Narrower, the bar keeps only the name: a badge there would
 * crowd an iPhone's bar, so the listing shows it under its title instead.
 */
export function useBranchInBar(): boolean {
	return useWindowDimensions().width >= WIDE_WINDOW;
}
