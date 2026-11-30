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
 * `<position>_<shot>.png`, the position in the whole set, which deliver sorts by.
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
 * fastlane 2.242.0's spaceship): it edits the newest of them. Deliver cannot be pointed at any
 * other version: every upload step asks for that one, and `--app_version` only renames it
 * (`ensure_version!`), which `--skip_app_version_update true` turns off.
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
 * The one state a push to main writes to: a draft (Prepare for Submission) that has never been
 * sent for review. A rejected or pulled version is left for the owner to fix by hand.
 */
const DRAFT_STATES = new Set(["PREPARE_FOR_SUBMISSION"]);

/**
 * The states a version named by hand may be in: deliver's, less Waiting for Review, which App
 * Store Connect locks until the version is pulled from review.
 */
const EDITABLE_STATES = new Set([
	"PREPARE_FOR_SUBMISSION",
	"DEVELOPER_REJECTED",
	"REJECTED",
	"METADATA_REJECTED",
	"INVALID_BINARY",
]);

/** An App Store version string: one to three numbers separated by dots, such as `0.7.0`. */
const VERSION_STRING = /^\d+(\.\d+){0,2}$/;

/**
 * The version a manual run asks for (`APP_STORE_VERSION`, the workflow's `version` input), or
 * undefined when none is given. Anything that is not a version string is an error.
 */
export function requestedVersion(value: string | undefined): string | undefined {
	const trimmed = value?.trim() ?? "";
	if (trimmed === "") return undefined;
	if (!VERSION_STRING.test(trimmed))
		throw new Error(
			`"${trimmed}" is not an App Store version string: give one like 0.7.0 (up to three numbers separated by dots)`,
		);
	return trimmed;
}

export type SyncPlan =
	| { kind: "upload"; version: string; state: string }
	| { kind: "skip"; reason: string }
	| { kind: "fail"; reason: string };

function compareVersions(first: string, second: string): number {
	return first.localeCompare(second, undefined, { numeric: true });
}

/** The version deliver would edit: the newest in one of its edit states. */
function deliverTarget(versions: readonly StoreVersion[]): StoreVersion | undefined {
	return versions
		.filter((version) => DELIVER_EDIT_STATES.has(version.state))
		.sort((first, second) => compareVersions(first.versionString, second.versionString))
		.at(-1);
}

function listVersions(versions: readonly StoreVersion[]): string {
	const states = versions.map((version) => `${version.versionString} ${version.state}`);
	return states.length > 0 ? states.join(", ") : "none";
}

/**
 * Whether the listing can go up now, and to which version.
 *
 * With no `requested` version (a push to main) it goes up only when the version deliver would
 * edit is a draft; otherwise the sync is skipped. Deliver would wait over twenty minutes for a
 * version to edit and then fail, and a live version takes no change but its promotional text,
 * which deliver's live mode (`--edit_live`) cannot send alone.
 *
 * With a `requested` version (a manual run) that exact version must exist, be editable and be
 * the one deliver edits; anything else fails, so a request the job cannot honour is seen.
 */
export function syncPlan(versions: readonly StoreVersion[], requested?: string): SyncPlan {
	const target = deliverTarget(versions);
	const listed = `versions: ${listVersions(versions)}`;
	if (requested === undefined) {
		if (target && DRAFT_STATES.has(target.state))
			return { kind: "upload", version: target.versionString, state: target.state };
		return {
			kind: "skip",
			reason: target
				? `version ${target.versionString} is ${target.state}, not a draft (Prepare for Submission): run the workflow by hand with its version to sync it anyway, or wait for a new version (${listed})`
				: `no version is being prepared: create the next version in App Store Connect and the listing syncs on the next push or manual run (${listed})`,
		};
	}
	const version = versions.find((candidate) => candidate.versionString === requested);
	if (!version)
		return {
			kind: "fail",
			reason: `App Store Connect has no iOS version ${requested} (${listed})`,
		};
	if (!EDITABLE_STATES.has(version.state))
		return {
			kind: "fail",
			reason: `version ${requested} is ${version.state}; App Store Connect only takes listing changes on a version that is Prepare for Submission, Rejected, Metadata Rejected, Developer Rejected or Invalid Binary (${listed})`,
		};
	if (target !== version)
		return {
			kind: "fail",
			reason: `deliver always edits the newest version not yet live, which is ${target?.versionString} (${target?.state}), not ${requested}, and cannot be pointed at another: not uploading (${listed})`,
		};
	return { kind: "upload", version: version.versionString, state: version.state };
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
