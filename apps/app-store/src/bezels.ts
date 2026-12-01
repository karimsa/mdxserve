/**
 * Apple's bezels that exist (`bezels/` is gitignored: their licence forbids redistributing them,
 * so a fresh clone and CI have none), by file name. A glob that matches nothing is empty, so a
 * missing bezel never fails the build: the frame draws the phone instead.
 */
const found = import.meta.glob<string>("../bezels/*.png", {
	eager: true,
	query: "?url",
	import: "default",
});

export function bezelUrl(file: string): string | undefined {
	return found[`../bezels/${file}`];
}
