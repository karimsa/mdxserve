// `yarn play-store metadata`: writes fastlane supply's folder from listing.md and screenshots/.
//
// fastlane-metadata/android/en-US/ holds the listing's title, short and full description
// (`title.txt`, `short_description.txt`, `full_description.txt`) and `images/`: the icon, the
// feature graphic and `phoneScreenshots/<position>_<shot>.png`, numbered in the set's order so
// supply's sort of the file names keeps it. Each image is checked for its exact Google Play size
// and, but for the icon, the absence of an alpha channel. A shot with no committed image (its
// capture is missing, so export only wrote a placeholder to out/) is left out.
//
// The folder is gitignored and written from scratch each time, so a removed shot does not
// linger. It needs no captures and no network, so CI runs it from a fresh clone.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { parseListing } from "../src/listing.ts";
import { ASSETS, SHOTS, shotById, type ShotId } from "../src/shots.ts";
import {
	imageProblem,
	PHONE_SCREENSHOTS,
	supplyMetadata,
	supplyScreenshots,
	SUPPLY_ASSETS,
} from "../src/supply.ts";

const storeRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const metadataDir = path.join(storeRoot, "fastlane-metadata", "android");
const languageDir = path.join(metadataDir, "en-US");
const imagesDir = path.join(languageDir, "images");
const committedDir = path.join(storeRoot, "screenshots");

function show(file: string): void {
	console.log(path.relative(process.cwd(), file));
}

/** Copies `source` to `target` after checking it against `rule`. */
async function copyImage(
	source: string,
	target: string,
	rule: { width: number; height: number; alpha: boolean },
): Promise<void> {
	const problem = imageProblem(await sharp(source).metadata(), rule);
	if (problem)
		throw new Error(`${path.relative(storeRoot, source)} ${problem}: run yarn play-store export`);
	fs.mkdirSync(path.dirname(target), { recursive: true });
	fs.copyFileSync(source, target);
	show(target);
}

fs.rmSync(path.join(storeRoot, "fastlane-metadata"), { recursive: true, force: true });

const listing = parseListing(fs.readFileSync(path.join(storeRoot, "listing.md"), "utf8"));
for (const [file, contents] of supplyMetadata(listing)) {
	const target = path.join(metadataDir, file);
	fs.mkdirSync(path.dirname(target), { recursive: true });
	fs.writeFileSync(target, contents);
	show(target);
}

for (const { id, file, alpha } of SUPPLY_ASSETS) {
	const source = path.join(committedDir, `${id}.png`);
	if (!fs.existsSync(source))
		throw new Error(`screenshots/${id}.png is missing: run yarn play-store export`);
	const { canvas } = ASSETS.find((asset) => asset.id === id)!;
	await copyImage(source, path.join(imagesDir, file), { ...canvas, alpha });
}

const committed = new Set<ShotId>(
	SHOTS.map((shot) => shot.id).filter((id) => fs.existsSync(path.join(committedDir, `${id}.png`))),
);
for (const shot of SHOTS)
	if (!committed.has(shot.id)) console.log(`${shot.id}: no screenshots/${shot.id}.png, left out`);
for (const { id, name } of supplyScreenshots(committed))
	await copyImage(
		path.join(committedDir, `${id}.png`),
		path.join(imagesDir, PHONE_SCREENSHOTS, name),
		{ ...shotById(id).canvas, alpha: false },
	);
