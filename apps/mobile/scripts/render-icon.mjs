// Renders the app icon, the mark the Android adaptive icon shows, and the opening screen (the
// launch images in light and dark, and src/opening/lockup.json the in-app opening draws from),
// from the project logo (apps/web/src/public/favicon.svg) and the bundled Manrope; and the tab
// bar's Android icons (assets/tabs/) from the installed lucide glyphs. Run `yarn mobile icon`
// after the logo or lucide changes, and commit what it writes: the output is the same,
// byte for byte, on every run. `--out <dir>` writes them under another directory instead
// (tests/app-icon.test.ts compares that with what is committed).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import sharp from "sharp";
import { __iconNode as libraryGlyph } from "lucide-react/dist/esm/icons/library-big.mjs";
import { __iconNode as searchGlyph } from "lucide-react/dist/esm/icons/search.mjs";
import { __iconNode as serverGlyph } from "lucide-react/dist/esm/icons/server.mjs";
import { __iconNode as settingsGlyph } from "lucide-react/dist/esm/icons/settings.mjs";
import { buildLockup, launchSvg, logoParts } from "./opening/lockup.mjs";

const mobileRoot = resolve(import.meta.dirname, "..");
const repositoryRoot = resolve(mobileRoot, "../..");
const size = 1024;
const outFlag = process.argv.indexOf("--out");
const outRoot = outFlag === -1 ? mobileRoot : resolve(process.argv[outFlag + 1]);
/** Where one output file goes, made ready to write. */
function outPath(file) {
	const path = resolve(outRoot, file);
	mkdirSync(dirname(path), { recursive: true });
	return path;
}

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
	await output.png({ compressionLevel: 9 }).toFile(outPath(file));
	console.log(`Wrote ${file}`);
}

// The logo's own proportions: the mark spans about 70% of the width and stays clear of the
// corners iOS rounds off.
await render(iconSvg({ scale: 1, withTile: true }), "assets/icon.png", { opaque: true });
// The adaptive icon's foreground. Android masks the adaptive icon to its centre 66 of 108 dp,
// so the mark shrinks to stay inside.
await render(iconSvg({ scale: 0.7, withTile: false }), "assets/mark.png", { opaque: false });

// The opening screen: the splash plugin scales these to `imageWidth` (lockup.box points) at 1x,
// 2x and 3x, so they are drawn at 3x.
const lockup = buildLockup(logoParts(logo));
for (const theme of ["light", "dark"]) {
	await render(launchSvg(lockup, theme, lockup.box * 3), `assets/opening-${theme}.png`, {
		opaque: false,
	});
}
writeFileSync(outPath("src/opening/lockup.json"), `${JSON.stringify(lockup, null, "\t")}\n`);
console.log("Wrote src/opening/lockup.json");

// The tab bar's icons on Android (app/(tabs)/_layout.tsx), where a tab icon must be an image:
// the lucide glyph the app draws elsewhere, in white on transparency for Android to tint, with
// the stroke `Icon` (@mdxserve/ui/primitives/Icon) uses. 24 dp at 1x, 2x and 3x. iOS keeps
// its SF Symbols.
const TAB_GLYPHS = {
	library: libraryGlyph,
	search: searchGlyph,
	servers: serverGlyph,
	settings: settingsGlyph,
};
const TAB_ICON_POINTS = 24;
for (const [tab, glyph] of Object.entries(TAB_GLYPHS)) {
	const elements = glyph
		.map(([tag, { key: _key, ...attributes }]) => {
			const pairs = Object.entries(attributes).map(([name, value]) => `${name}="${value}"`);
			return `<${tag} ${pairs.join(" ")}/>`;
		})
		.join("");
	for (const scale of [1, 2, 3]) {
		const pixels = TAB_ICON_POINTS * scale;
		const svg =
			`<svg xmlns="http://www.w3.org/2000/svg" width="${pixels}" height="${pixels}" viewBox="0 0 24 24" ` +
			`fill="none" stroke="#ffffff" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">` +
			`${elements}</svg>`;
		const suffix = scale === 1 ? "" : `@${scale}x`;
		await render(svg, `assets/tabs/${tab}${suffix}.png`, { opaque: false });
	}
}
