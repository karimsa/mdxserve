// The opening screen's lockup: the logo's tile with the wordmark beneath it, in a square the
// launch screen centres (expo-splash-screen's `imageWidth`). One geometry feeds both the launch
// images and src/opening/lockup.json, which the in-app opening draws from, so the two coincide.
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { loadFont } from "./font-outlines.mjs";

const require = createRequire(import.meta.url);
const manrope = (face) =>
	resolve(
		dirname(require.resolve("@expo-google-fonts/manrope/package.json")),
		face,
		`Manrope_${face}.ttf`,
	);

/** The square the launch screen centres, in points: the splash plugin's `imageWidth`. */
const BOX = 240;
/** The tile's side, the gap under it and the wordmark's size, in points (the chosen mock-up). */
const TILE = 104;
const GAP = 22;
const FONT_SIZE = 34;
const LETTER_SPACING = -0.8;

/**
 * The page and wordmark colours per theme. Dark is the chosen mock-up; light follows the light
 * tokens (packages/ui/src/tokens/colors.css: --n-25, --n-950, --teal-600). The tile and its mark
 * are the app icon's in both.
 */
const THEMES = {
	light: { page: "#fbfbf9", mdx: "#111110", serve: "#0a7472" },
	dark: { page: "#030712", mdx: "#f3f4f6", serve: "#5eb8b0" },
};

/** Reads the parts of the logo SVG the lockup draws, failing loudly when its shape changes. */
export function logoParts(logo) {
	const rects = logo.match(/<rect\b[^>]*\/>/g) ?? [];
	if (rects.length !== 1) throw new Error(`Expected one <rect> in the logo, found ${rects.length}`);
	const attribute = (element, name) => {
		const match = new RegExp(`\\s${name}="([^"]+)"`).exec(element);
		if (!match) throw new Error(`No ${name} on ${element}`);
		return match[1];
	};
	const paths = logo.match(/<path\b[^>]*\/>/g) ?? [];
	if (paths.length !== 2)
		throw new Error(`Expected two <path>s in the logo, found ${paths.length}`);
	const root = /<svg\b[^>]*>/.exec(logo)[0];
	const [, , grid] = attribute(root, "viewBox").split(/\s+/).map(Number);
	return {
		grid,
		strokeWidth: Number(attribute(root, "stroke-width")),
		tile: { color: attribute(rects[0], "fill"), radius: Number(attribute(rects[0], "rx")) },
		// The white hash, then the teal arrow: the lower bar and its head.
		hash: { d: attribute(paths[0], "d"), color: attribute(paths[0], "stroke") },
		arrow: { d: attribute(paths[1], "d"), color: attribute(paths[1], "stroke") },
	};
}

/** Where everything sits in the box, in points, and the wordmark's outlines. */
export function buildLockup(parts) {
	const bold = loadFont(manrope("800ExtraBold"));
	const regular = loadFont(manrope("400Regular"));
	// A CSS line box of `line-height: normal`: the font's ascender, descender and line gap.
	const scale = FONT_SIZE / bold.unitsPerEm;
	const lineHeight = (bold.ascender - bold.descender + bold.lineGap) * scale;
	const top = (BOX - (TILE + GAP + lineHeight)) / 2;
	const baseline = top + TILE + GAP + (bold.lineGap / 2 + bold.ascender) * scale;
	const options = { baseline, size: FONT_SIZE, letterSpacing: LETTER_SPACING };
	const width =
		bold.set("mdx", { x: 0, ...options }).advance +
		regular.set("serve", { x: 0, ...options }).advance;
	const left = (BOX - width) / 2;
	const mdx = bold.set("mdx", { x: left, ...options });
	const serve = regular.set("serve", { x: left + mdx.advance, ...options });
	const round = (value) => Math.round(value * 1000) / 1000;
	return {
		box: BOX,
		tile: { x: round((BOX - TILE) / 2), y: round(top), size: TILE },
		mark: parts,
		wordmark: { mdx: mdx.path, serve: serve.path },
		themes: THEMES,
	};
}

/** The tile and its mark, placed in the box. */
function tileSvg(lockup) {
	const { tile, mark } = lockup;
	const scale = tile.size / mark.grid;
	return (
		`<g transform="translate(${tile.x} ${tile.y}) scale(${scale})" fill="none" stroke-width="${mark.strokeWidth}" stroke-linecap="round" stroke-linejoin="round">` +
		`<rect width="${mark.grid}" height="${mark.grid}" rx="${mark.tile.radius}" fill="${mark.tile.color}"/>` +
		`<path d="${mark.hash.d}" stroke="${mark.hash.color}"/>` +
		`<path d="${mark.arrow.d}" stroke="${mark.arrow.color}"/></g>`
	);
}

/** The launch image of one theme: the lockup on a transparent square, `pixels` wide. */
export function launchSvg(lockup, theme, pixels) {
	const colors = lockup.themes[theme];
	return (
		`<svg xmlns="http://www.w3.org/2000/svg" width="${pixels}" height="${pixels}" viewBox="0 0 ${lockup.box} ${lockup.box}">` +
		tileSvg(lockup) +
		`<path d="${lockup.wordmark.mdx}" fill="${colors.mdx}"/>` +
		`<path d="${lockup.wordmark.serve}" fill="${colors.serve}"/></svg>`
	);
}

/**
 * Android's launch image: the lockup's square with the tile where the lockup has it and no
 * wordmark. Android 12 and later show the launch image inside a circle that would crop the
 * wordmark; the tile fits it. The tile's colours are the same in both themes.
 */
export function launchMarkSvg(lockup, pixels) {
	return (
		`<svg xmlns="http://www.w3.org/2000/svg" width="${pixels}" height="${pixels}" viewBox="0 0 ${lockup.box} ${lockup.box}">` +
		`${tileSvg(lockup)}</svg>`
	);
}
