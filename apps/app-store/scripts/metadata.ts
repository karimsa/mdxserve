// `yarn app-store metadata`: writes fastlane deliver's folders from listing.md.
//
// - fastlane-metadata/: the listing's text, one file per field (deliver's layout), with the
//   review contact's phone number from $APP_STORE_REVIEW_PHONE or
//   ~/.appstoreconnect/review-phone.txt: the repository is public, so it never holds it.
// - fastlane-screenshots/en-US/: out/<shot>.png for every shot with a real capture
//   (captures/<shot>.png), numbered in the set's order. A shot without one is left out.
//
// Both folders are gitignored and written from scratch each time.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deliverMetadata, parseListing } from "../src/listing.ts";
import { SHOTS } from "../src/shots.ts";

const storeRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const metadataDir = path.join(storeRoot, "fastlane-metadata");
const screenshotsDir = path.join(storeRoot, "fastlane-screenshots");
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

function copyScreenshots(): void {
	const target = path.join(screenshotsDir, "en-US");
	fs.rmSync(screenshotsDir, { recursive: true, force: true });
	fs.mkdirSync(target, { recursive: true });
	for (const [index, shot] of SHOTS.entries()) {
		if (!fs.existsSync(path.join(storeRoot, "captures", `${shot.id}.png`))) {
			console.log(`${shot.id}: no capture, left out`);
			continue;
		}
		const image = path.join(storeRoot, "out", `${shot.id}.png`);
		if (!fs.existsSync(image))
			throw new Error(
				`${shot.id} has a capture but no out/${shot.id}.png: run yarn app-store export`,
			);
		const name = `${index + 1}_${shot.id}.png`;
		fs.copyFileSync(image, path.join(target, name));
		console.log(`${path.relative(process.cwd(), path.join(target, name))}`);
	}
}

writeMetadata();
copyScreenshots();
