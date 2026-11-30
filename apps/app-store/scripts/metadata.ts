// `yarn app-store metadata`: writes fastlane deliver's folders from listing.md and screenshots/.
//
// - fastlane-metadata/: the listing's text, one file per field (deliver's layout), with the
//   review contact's phone number from $APP_STORE_REVIEW_PHONE or
//   ~/.appstoreconnect/review-phone.txt: the repository is public, so it never holds it.
// - fastlane-screenshots/en-US/: the committed screenshots/<shot>.png, numbered in the set's
//   order, each checked for its exact App Store size and the absence of an alpha channel. A shot
//   with no committed image (its capture is missing, so export only wrote a placeholder to out/)
//   is left out.
//
// Both folders are gitignored and written from scratch each time. Neither needs captures/, so
// CI runs it from a fresh clone.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { deliverScreenshots } from "../src/deliver.ts";
import { deliverMetadata, parseListing } from "../src/listing.ts";
import { shotById, SHOTS, type ShotId } from "../src/shots.ts";

const storeRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const metadataDir = path.join(storeRoot, "fastlane-metadata");
const screenshotsDir = path.join(storeRoot, "fastlane-screenshots");
const committedDir = path.join(storeRoot, "screenshots");
const PHONE_FILE = path.join(os.homedir(), ".appstoreconnect", "review-phone.txt");

/** The review contact's phone number, which App Store Connect requires. */
function reviewPhone(): string {
	const fromEnv = process.env.APP_STORE_REVIEW_PHONE?.trim();
	if (fromEnv) return fromEnv;
	const fromFile = fs.existsSync(PHONE_FILE) ? fs.readFileSync(PHONE_FILE, "utf8").trim() : "";
	if (fromFile) return fromFile;
	throw new Error(
		`No App Review phone number: put it in ${PHONE_FILE} (for example +1 555 555 0100) or set APP_STORE_REVIEW_PHONE.`,
	);
}

function writeMetadata(): void {
	const listing = parseListing(fs.readFileSync(path.join(storeRoot, "listing.md"), "utf8"));
	const files = deliverMetadata(listing, reviewPhone());
	fs.rmSync(metadataDir, { recursive: true, force: true });
	for (const [file, contents] of files) {
		const target = path.join(metadataDir, file);
		fs.mkdirSync(path.dirname(target), { recursive: true });
		fs.writeFileSync(target, contents);
	}
	console.log(`${path.relative(process.cwd(), metadataDir)}/  ${files.size} files`);
}

async function copyScreenshots(): Promise<void> {
	const target = path.join(screenshotsDir, "en-US");
	fs.rmSync(screenshotsDir, { recursive: true, force: true });
	fs.mkdirSync(target, { recursive: true });
	const committed = new Set<ShotId>(
		SHOTS.map((shot) => shot.id).filter((id) =>
			fs.existsSync(path.join(committedDir, `${id}.png`)),
		),
	);
	for (const shot of SHOTS)
		if (!committed.has(shot.id)) console.log(`${shot.id}: no screenshots/${shot.id}.png, left out`);
	for (const { id, name } of deliverScreenshots(committed)) {
		const image = path.join(committedDir, `${id}.png`);
		const { canvas } = shotById(id);
		const meta = await sharp(image).metadata();
		if (meta.width !== canvas.width || meta.height !== canvas.height || meta.hasAlpha)
			throw new Error(
				`screenshots/${id}.png is ${meta.width}×${meta.height}${meta.hasAlpha ? " with alpha" : ""}; App Store Connect takes ${canvas.width}×${canvas.height} with no alpha: run yarn app-store export`,
			);
		fs.copyFileSync(image, path.join(target, name));
		console.log(path.relative(process.cwd(), path.join(target, name)));
	}
}

writeMetadata();
await copyScreenshots();
