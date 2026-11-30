// `yarn app-store upload`: sends the listing's text and screenshots to App Store Connect with
// fastlane deliver, after `yarn app-store metadata` has written them. It never uploads a build,
// never submits the version for review and never releases it (`src/deliver.ts` has the command).
//
// It first asks App Store Connect which version deliver would edit. By default it uploads only
// to a draft (Prepare for Submission); otherwise it says why and exits 0 without running deliver.
// With APP_STORE_VERSION (the workflow's manual `version` input, such as 0.7.0) it uploads to
// that exact version if it is editable and is the one deliver edits, and fails if not.
//
// The App Store Connect API key is the JSON file fastlane takes (key_id, issuer_id, key), at
// $APP_STORE_CONNECT_API_KEY_PATH or ~/.appstoreconnect/api-key.json. Locally it runs the
// fastlane on the PATH, which shows its HTML preview and asks before uploading. With
// APP_STORE_CI=1 (the App Store sync workflow) it runs `bundle exec fastlane` from this
// workspace's Gemfile, without the preview, and prints its notice as a GitHub annotation.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
	apiToken,
	BUNDLE_ID,
	deliverArgs,
	requestedVersion,
	syncPlan,
	type ApiKey,
} from "../src/deliver.ts";

const storeRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const metadataDir = path.join(storeRoot, "fastlane-metadata");
const screenshotsDir = path.join(storeRoot, "fastlane-screenshots");
const API = "https://api.appstoreconnect.apple.com/v1";
const ci = process.env.APP_STORE_CI === "1";

function notice(message: string): void {
	console.log(ci ? `::notice title=App Store sync::${message}` : message);
}

function error(message: string): void {
	console.error(ci ? `::error title=App Store sync::${message}` : message);
}

/** GETs `pathAndQuery` from App Store Connect's API. */
async function get<Body>(token: string, pathAndQuery: string): Promise<Body> {
	const response = await fetch(`${API}${pathAndQuery}`, {
		headers: { authorization: `Bearer ${token}` },
	});
	if (!response.ok)
		throw new Error(`App Store Connect answered ${response.status} to GET ${pathAndQuery}`);
	return (await response.json()) as Body;
}

/** Every App Store version of the app on iOS, with its state. */
async function storeVersions(apiKey: ApiKey) {
	const token = apiToken(apiKey);
	const apps = await get<{ data: { id: string }[] }>(
		token,
		`/apps?filter[bundleId]=${encodeURIComponent(BUNDLE_ID)}&fields[apps]=bundleId`,
	);
	const app = apps.data[0];
	if (!app) throw new Error(`App Store Connect has no app ${BUNDLE_ID} this key can see`);
	const versions = await get<{
		data: {
			attributes: { versionString: string; appVersionState?: string; appStoreState?: string };
		}[];
	}>(
		token,
		`/apps/${app.id}/appStoreVersions?filter[platform]=IOS&fields[appStoreVersions]=versionString,appVersionState,appStoreState&limit=200`,
	);
	return versions.data.map(({ attributes }) => ({
		versionString: attributes.versionString,
		state: attributes.appVersionState ?? attributes.appStoreState ?? "UNKNOWN",
	}));
}

async function main() {
	const requested = requestedVersion(process.env.APP_STORE_VERSION);
	const apiKeyPath =
		process.env.APP_STORE_CONNECT_API_KEY_PATH ??
		path.join(os.homedir(), ".appstoreconnect", "api-key.json");
	if (!fs.existsSync(apiKeyPath))
		throw new Error(
			`No App Store Connect API key at ${apiKeyPath}: put fastlane's key JSON there or set APP_STORE_CONNECT_API_KEY_PATH.`,
		);
	for (const dir of [metadataDir, screenshotsDir])
		if (!fs.existsSync(dir)) throw new Error(`${dir} is missing: run yarn app-store metadata`);

	const apiKey = JSON.parse(fs.readFileSync(apiKeyPath, "utf8")) as ApiKey;
	const plan = syncPlan(await storeVersions(apiKey), requested);
	if (plan.kind === "skip") {
		notice(`Not syncing the App Store listing: ${plan.reason}.`);
		return;
	}
	if (plan.kind === "fail") {
		error(`Not syncing the App Store listing: ${plan.reason}.`);
		process.exitCode = 1;
		return;
	}
	console.log(`Syncing the App Store listing to version ${plan.version} (${plan.state}).`);

	const args = deliverArgs({
		apiKeyPath,
		metadataPath: metadataDir,
		screenshotsPath: screenshotsDir,
		ci,
	});
	execFileSync(ci ? "bundle" : "fastlane", ci ? ["exec", "fastlane", ...args] : args, {
		cwd: storeRoot,
		stdio: "inherit",
		env: { ...process.env, FASTLANE_SKIP_UPDATE_CHECK: "1", FASTLANE_HIDE_CHANGELOG: "1" },
	});
}

await main();
