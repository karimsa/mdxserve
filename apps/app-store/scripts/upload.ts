// `yarn app-store upload`: sends the listing's text and screenshots to App Store Connect with
// fastlane deliver, after `yarn app-store metadata` has written them. It never uploads a build,
// never submits the version for review and never releases it.
//
// The App Store Connect API key is the JSON file fastlane takes (key_id, issuer_id, key), at
// $APP_STORE_CONNECT_API_KEY_PATH or ~/.appstoreconnect/api-key.json. It needs fastlane on the
// PATH.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const storeRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const metadataDir = path.join(storeRoot, "fastlane-metadata");
const screenshotsDir = path.join(storeRoot, "fastlane-screenshots");
const BUNDLE_ID = "co.alibhai.mdxserve";

const apiKey =
	process.env.APP_STORE_CONNECT_API_KEY_PATH ??
	path.join(os.homedir(), ".appstoreconnect", "api-key.json");
if (!fs.existsSync(apiKey))
	throw new Error(
		`No App Store Connect API key at ${apiKey}: put fastlane's key JSON there or set APP_STORE_CONNECT_API_KEY_PATH.`,
	);
for (const dir of [metadataDir, screenshotsDir])
	if (!fs.existsSync(dir)) throw new Error(`${dir} is missing: run yarn app-store metadata`);

execFileSync(
	"fastlane",
	[
		"deliver",
		"--api_key_path",
		apiKey,
		"--app_identifier",
		BUNDLE_ID,
		"--platform",
		"ios",
		"--metadata_path",
		metadataDir,
		"--screenshots_path",
		screenshotsDir,
		"--skip_binary_upload",
		"true",
		"--submit_for_review",
		"false",
		"--automatic_release",
		"false",
	],
	{ cwd: storeRoot, stdio: "inherit" },
);
