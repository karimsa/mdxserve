import type { ShotId } from "./shots";

/**
 * The captures that exist (`captures/` is gitignored, so a fresh clone and CI have none), by
 * shot. A glob that matches nothing is empty, so a missing capture never fails the build.
 */
const found = import.meta.glob<string>("../captures/*.png", {
	eager: true,
	query: "?url",
	import: "default",
});

export function captureUrl(id: ShotId): string | undefined {
	return found[`../captures/${id}.png`];
}
