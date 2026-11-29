// Renders the app icon, and the mark the Android adaptive icon and the splash screen show, from
// the project logo (apps/web/src/public/favicon.svg). Run `yarn mobile icon` after the logo
// changes, and commit the PNGs it writes.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import sharp from "sharp";

const mobileRoot = resolve(import.meta.dirname, "..");
const repositoryRoot = resolve(mobileRoot, "../..");
const size = 1024;

const logo = readFileSync(resolve(repositoryRoot, "apps/web/src/public/favicon.svg"), "utf8");

// The logo is a rounded tile (one <rect>) under the mark's strokes (its <path>s). Anything else
// fails loudly instead of rendering wrong.
const tiles = logo.match(/<rect\b[^>]*\/>/g) ?? [];
if (tiles.length !== 1) throw new Error(`Expected one <rect> in the logo, found ${tiles.length}`);
const background = /fill="([^"]+)"/.exec(tiles[0])?.[1];
if (!background) throw new Error("The logo's <rect> has no fill");
const strokes = (logo.match(/<path\b[^>]*\/>/g) ?? []).join("");
if (!strokes) throw new Error("The logo has no <path>");
const viewBox = /viewBox="([^"]+)"/.exec(logo)[1];
const [, , logoWidth, logoHeight] = viewBox.split(/\s+/).map(Number);
// The stroke style on the root <svg>; the favicon's <style> only thickens it at tab sizes.
const strokeStyle = ["stroke-width", "stroke-linecap", "stroke-linejoin"]
	.map((name) => `${name}="${new RegExp(`<svg\\b[^>]*\\s${name}="([^"]+)"`).exec(logo)[1]}"`)
	.join(" ");

/**
 * The mark at `scale` of the canvas, about its centre. iOS rounds the corners itself, so the
 * tile becomes a full-bleed square; `withTile` false leaves it transparent.
 */
function iconSvg({ scale, withTile }) {
	const inset = (logoWidth * (1 - scale)) / 2;
	const tile = withTile
		? `<rect width="${logoWidth}" height="${logoHeight}" fill="${background}"/>`
		: "";
	return (
		`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${viewBox}" fill="none" ${strokeStyle}>` +
		`${tile}<g transform="translate(${inset} ${inset}) scale(${scale})">${strokes}</g></svg>`
	);
}

async function render(svg, file, { opaque }) {
	const image = sharp(Buffer.from(svg));
	// iOS rejects an icon with an alpha channel, even a fully opaque one.
	const output = opaque ? image.flatten({ background }).removeAlpha() : image.ensureAlpha();
	await output.png({ compressionLevel: 9 }).toFile(resolve(mobileRoot, file));
	console.log(`Wrote ${file}`);
}

// The logo's own proportions: the mark spans about 70% of the width and stays clear of the
// corners iOS rounds off.
await render(iconSvg({ scale: 1, withTile: true }), "assets/icon.png", { opaque: true });
// The adaptive icon's foreground and the splash screen. Android masks the adaptive icon to its
// centre 66 of 108 dp, so the mark shrinks to stay inside.
await render(iconSvg({ scale: 0.7, withTile: false }), "assets/mark.png", { opaque: false });
