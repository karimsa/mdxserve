// `yarn play-store export`: builds the Storybook and writes each image (`exportFrames`,
// `@mdxserve/app-store/export-frames`), opaque (Google Play refuses an alpha channel in a
// screenshot and the feature graphic):
//
// - a phone shot with a capture goes to `screenshots/<shot>.png`, which is committed.
// - a phone shot without one (its frame is a placeholder) goes to `out/<shot>.png`, gitignored,
//   for a look only: it never overwrites the committed image.
// - the feature graphic and the icon are not captures: they are always written to `screenshots/`.
//
//   tsx scripts/export.ts [--skip-build]
import path from "node:path";
import { fileURLToPath } from "node:url";
import { exportFrames } from "@mdxserve/app-store/export-frames";
import { ASSETS, SHOTS } from "../src/shots.ts";

/** Storybook derives the id from the title "Store/Shots" and the export name. */
const STORY_IDS: Record<string, string> = {
	"feature-graphic": "store-shots--feature-graphic",
	icon: "store-shots--icon",
};

await exportFrames({
	root: path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."),
	shots: [...SHOTS, ...ASSETS],
	storyId: (shot) => STORY_IDS[shot.id] ?? `store-shots--${shot.id}`,
});
