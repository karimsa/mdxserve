/** An image's own size, in CSS pixels: what the web lays an `<img>` out at, one to a point. */
export interface ImageSize {
	width: number;
	height: number;
}

/** A length of the root `<svg>` in CSS pixels ("80", "80px"); none for a percentage or `em`. */
function length(value: string | undefined): number | null {
	if (value === undefined) return null;
	const match = /^\s*(\d+(?:\.\d+)?)\s*(?:px)?\s*$/.exec(value);
	const pixels = match ? Number(match[1]) : Number.NaN;
	return pixels > 0 ? pixels : null;
}

/**
 * The size an SVG document gives itself, as a browser sizes it in an `<img>`: its root's `width`
 * and `height`, else its `viewBox`'s (one missing length taken from the other at the viewBox's
 * aspect ratio). Null when it says neither.
 * @internal Exported for its tests.
 */
export function svgSize(markup: string): ImageSize | null {
	const root = /<svg\b([^>]*)>/i.exec(markup)?.[1];
	if (root === undefined) return null;
	const attribute = (name: string) =>
		new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i")
			.exec(root)
			?.slice(1)
			.find((value) => value !== undefined);
	const width = length(attribute("width"));
	const height = length(attribute("height"));
	const box = attribute("viewBox")
		?.trim()
		.split(/[\s,]+/)
		.map(Number);
	const viewBox =
		box && box.length === 4 && box[2] > 0 && box[3] > 0 ? { width: box[2], height: box[3] } : null;
	if (width !== null && height !== null) return { width, height };
	if (viewBox === null) return null;
	if (width !== null) return { width, height: (width * viewBox.height) / viewBox.width };
	if (height !== null) return { width: (height * viewBox.width) / viewBox.height, height };
	return viewBox;
}

/** The size read from each SVG's markup, by URL, once per run of the app. */
const sizes = new Map<string, Promise<ImageSize | null>>();

/**
 * The size SVG `url` gives itself, read from its markup (fetched once, with `headers`). An SVG's
 * own size is not what expo-image reports for it: it draws one larger. Null when the markup
 * cannot be read or says no size; a failed fetch is tried again next time.
 */
export function fetchSvgSize(
	url: string,
	headers: Record<string, string> | undefined,
): Promise<ImageSize | null> {
	const known = sizes.get(url);
	if (known) return known;
	const reading = fetch(url, { headers })
		.then(async (response) => (response.ok ? svgSize(await response.text()) : null))
		.catch(() => null)
		.then((size) => {
			if (size === null) sizes.delete(url);
			return size;
		});
	sizes.set(url, reading);
	return reading;
}
