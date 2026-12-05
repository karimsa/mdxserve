// `yarn app-store export`: builds the Storybook and writes each shot's image (`exportFrames`,
// `src/export-frames.ts`), opaque (App Store Connect refuses an alpha channel):
//
// - a shot with a capture goes to `screenshots/<shot>.png`, which is committed: it is what
//   `yarn app-store metadata` and the App Store sync workflow upload.
//   A Duo or iPad shot is framed in Apple's bezel (`bezels/`, gitignored): export refuses to
//   write a captured Duo or iPad shot without it.
// - a shot without one (its frame is a placeholder) goes to `out/<shot>.png`, gitignored, for a
//   look only. It never overwrites the committed image, so a clone without the captures cannot
//   replace the real screenshots with placeholders, and a shot never committed is never uploaded.
//
//   tsx scripts/export.ts [--skip-build]
import path from "node:path";
import { fileURLToPath } from "node:url";
import { exportFrames } from "../src/export-frames.ts";
import { SHOTS } from "../src/shots.ts";

await exportFrames({
	root: path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."),
	shots: SHOTS,
	// Storybook derives the id from the title "Store/Shots" and the export name.
	storyId: (shot) => `store-shots--${shot.id}`,
	// A real image is never framed in the drawn phone when Apple's bezel belongs there: that
	// would replace the committed image with a worse one.
	check: async (frame, shot) => {
		if ((await frame.getAttribute("data-bezel")) === "missing")
			throw new Error(
				`${shot.id}: Apple's bezel is missing from apps/app-store/bezels/ (AGENTS.md, "App Store listing", says where to get it)`,
			);
	},
});
