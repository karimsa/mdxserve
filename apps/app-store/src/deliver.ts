/**
 * What `yarn app-store metadata` and `yarn app-store upload` hand fastlane deliver: which of the
 * committed screenshots go up, the deliver command line, and whether App Store Connect's
 * current version can take the listing at all. Pure, so the tests cover each without fastlane or
 * the network.
 */
import { createSign } from "node:crypto";
import { SHOTS, type ShotId } from "./shots.ts";

export const BUNDLE_ID = "co.alibhai.mdxserve";

/**
 * The screenshots deliver uploads, in the set's order: every shot with a committed image
 * (`screenshots/<shot>.png`). A shot whose capture is missing has none, since `yarn app-store
 * export` writes a placeholder to `out/` only, so it is left out. Each file is named
 * `<position>_<shot>.png`, the position in `SHOTS`. Deliver files each image in a display set by
 * its size (the iPhone 6.9" set, or the iPhone Duo set for both Duo sizes) and orders each set by
 * a natural sort of the file names, so each set keeps the order `SHOTS` lists it in.
 */
export function deliverScreenshots(committed: ReadonlySet<ShotId>): { id: ShotId; name: string }[] {
	return SHOTS.flatMap((shot, index) =>
		committed.has(shot.id) ? [{ id: shot.id, name: `${index + 1}_${shot.id}.png` }] : [],
	);
}

interface DeliverOptions {
	apiKeyPath: string;
	metadataPath: string;
	screenshotsPath: string;
	/** CI runs it unattended: no HTML preview to confirm. Locally deliver asks first. */
	ci: boolean;
}

/**
 * `fastlane deliver`'s arguments. Whatever the mode it never uploads or picks up a build, never
 * creates or renames a version, never runs precheck, never submits for review and never
 * releases; the screenshots on App Store Connect are replaced with the ones given.
 */
export function deliverArgs({
	apiKeyPath,
	metadataPath,
	screenshotsPath,
	ci,
}: DeliverOptions): string[] {
	return [
		"deliver",
		"--api_key_path",
		apiKeyPath,
		"--app_identifier",
		BUNDLE_ID,
		"--platform",
		"ios",
		"--metadata_path",
		metadataPath,
		"--screenshots_path",
		screenshotsPath,
		"--skip_binary_upload",
		"true",
		// deliver infers a version from any *.ipa it finds and then creates or renames the
		// version on App Store Connect to match; this keeps it to the version being edited.
		"--skip_app_version_update",
		"true",
		"--overwrite_screenshots",
		"true",
		"--submit_for_review",
		"false",
		"--run_precheck_before_submit",
		"false",
		"--automatic_release",
		"false",
		...(ci ? ["--force", "true"] : []),
	];
}

/** An app store version as App Store Connect's API lists it. */
export interface StoreVersion {
	versionString: string;
	/** `appVersionState`, or the older `appStoreState` when the API leaves the newer one out. */
	state: string;
}

/**
 * The states deliver takes a version in as the one to edit (`get_edit_app_store_version` in
 * fastlane's spaceship): it edits the newest of them.
 */
const DELIVER_EDIT_STATES = new Set([
	"PREPARE_FOR_SUBMISSION",
	"DEVELOPER_REJECTED",
	"REJECTED",
	"METADATA_REJECTED",
	"WAITING_FOR_REVIEW",
	"INVALID_BINARY",
]);

/**
 * The one state the sync writes to: a draft (Prepare for Submission) that has never been sent
 * for review. A rejected or pulled version is left for the owner to fix by hand.
 */
const EDITABLE_STATES = new Set(["PREPARE_FOR_SUBMISSION"]);

export type SyncPlan =
	{ kind: "upload"; version: string; state: string } | { kind: "skip"; reason: string };

function compareVersions(first: string, second: string): number {
	return first.localeCompare(second, undefined, { numeric: true });
}

/**
 * Whether the listing can go up now. Deliver would wait over twenty minutes for a version to
 * edit and then fail. A version that is live or in review takes no changes but its promotional
 * text, and deliver's live mode (`--edit_live`) cannot send that alone: it still waits for an
 * editable app info and sets the release type. So with no editable version the sync is skipped.
 */
export function syncPlan(versions: readonly StoreVersion[]): SyncPlan {
	const target = versions
		.filter((version) => DELIVER_EDIT_STATES.has(version.state))
		.sort((first, second) => compareVersions(first.versionString, second.versionString))
		.at(-1);
	if (target && EDITABLE_STATES.has(target.state))
		return { kind: "upload", version: target.versionString, state: target.state };
	const states = versions.map((version) => `${version.versionString} ${version.state}`);
	const listed = states.length > 0 ? states.join(", ") : "none";
	return {
		kind: "skip",
		reason: target
			? `version ${target.versionString} is ${target.state}, which App Store Connect does not let the listing change in: pull it from review, or wait for a new version (versions: ${listed})`
			: `no version is being prepared, so App Store Connect only lets the promotional text change: create the next version in App Store Connect and the listing syncs on the next push or manual run (versions: ${listed})`,
	};
}

/** The App Store Connect API key in fastlane's JSON format. */
export interface ApiKey {
	key_id: string;
	issuer_id: string;
	/** The .p8 file's contents (a PEM PKCS#8 EC private key). */
	key: string;
}

function base64url(value: string | Buffer): string {
	return Buffer.from(value).toString("base64url");
}

/**
 * A token for App Store Connect's API: an ES256 JWT for the team key, valid for ten minutes
 * (Apple refuses one that lives longer than twenty).
 */
export function apiToken(apiKey: ApiKey, now = Date.now()): string {
	const issuedAt = Math.floor(now / 1000);
	const header = base64url(JSON.stringify({ alg: "ES256", kid: apiKey.key_id, typ: "JWT" }));
	const payload = base64url(
		JSON.stringify({
			iss: apiKey.issuer_id,
			iat: issuedAt,
			exp: issuedAt + 600,
			aud: "appstoreconnect-v1",
		}),
	);
	const signature = createSign("SHA256")
		.update(`${header}.${payload}`)
		.sign({ key: apiKey.key, dsaEncoding: "ieee-p1363" });
	return `${header}.${payload}.${base64url(signature)}`;
}
