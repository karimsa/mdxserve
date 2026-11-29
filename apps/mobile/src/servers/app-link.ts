import type { AppLink } from "@mdxserve/shared/pairing";

/**
 * The `mdxserve://pair` link the system last handed the app, held in memory so its code never
 * enters a route, its parameters or the history. The link screen takes it once.
 */
let held: AppLink | undefined;
let version = 0;
const listeners = new Set<() => void>();

export function holdAppLink(link: AppLink): void {
	held = link;
	version += 1;
	for (const listener of [...listeners]) listener();
}

/** The held link, forgotten as it is taken. */
export function takeAppLink(): AppLink | undefined {
	const link = held;
	held = undefined;
	return link;
}

/** For `useSyncExternalStore`: a new number each time a link arrives. */
export function appLinkVersion(): number {
	return version;
}

export function onAppLink(listener: () => void): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}
