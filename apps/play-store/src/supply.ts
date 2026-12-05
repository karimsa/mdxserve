/**
 * What `yarn play-store metadata` and `yarn play-store upload` hand fastlane supply: the files it
 * reads, which of the committed images go up, the supply command line, where the service account
 * key is, and how to tell that Google Play has no such app yet. Pure, so the tests cover each
 * without fastlane or the network.
 */
import path from "node:path";
import type { Listing } from "./listing.ts";
import { ASSETS, SHOTS, type ShotId } from "./shots.ts";

/**
 * The package name Google Play fixes at the first upload. It never changes.
 * @internal Exported for its tests.
 */
export const PACKAGE_NAME = "co.alibhai.mdxserve";

/**
 * The track supply reads a release from. Supply does not write to it (see `supplyArgs`), but a
 * listing-only run still looks up "the release on this track" before it saves the text and
 * images (`perform_upload_meta` in supply's `uploader.rb`, which fails with "Unable to find the
 * requested track" or "Could not find release" when the track has none, and with "More than one
 * release found" when it has several), and its default is `production`, which an app in a
 * closed test does not have. So this is the track the first build was uploaded to by hand, and
 * the one `apps/mobile/eas.json`'s `submit.production.android.track` names: a test keeps the two
 * equal.
 * @internal Exported for its tests.
 */
export const TRACK = "internal";

/** The one language the listing is written in. */
const LANGUAGE = "en-US";

/**
 * supply's text files, relative to the metadata folder (`fastlane-metadata/android`). Written as
 * the listing has them, with no trailing newline: supply sends a file's bytes as the field, so
 * the value reaches Google Play as `listing.md` holds it.
 */
export function supplyMetadata(listing: Listing): Map<string, string> {
	return new Map([
		[`${LANGUAGE}/title.txt`, listing.name],
		[`${LANGUAGE}/short_description.txt`, listing.shortDescription],
		[`${LANGUAGE}/full_description.txt`, listing.fullDescription],
	]);
}

/** The icon and feature graphic's file names in supply's `images/` folder, and the rules each must meet. */
export const SUPPLY_ASSETS = [
	{ id: "icon", file: "icon.png", alpha: true },
	{ id: "feature-graphic", file: "featureGraphic.png", alpha: false },
] as const satisfies readonly { id: (typeof ASSETS)[number]["id"]; file: string; alpha: boolean }[];

/** The folder of phone screenshots inside `images/`. */
export const PHONE_SCREENSHOTS = "phoneScreenshots";

/**
 * The phone screenshots supply uploads, in the set's order: every shot with a committed image.
 * Each file is `<position>_<shot>.png`, the position in `SHOTS` padded to two digits, because
 * supply sorts the file names as plain strings (`Dir.glob(...).sort`), where "10_" would come
 * before "2_".
 */
export function supplyScreenshots(committed: ReadonlySet<ShotId>): { id: ShotId; name: string }[] {
	return SHOTS.flatMap((shot, index) =>
		committed.has(shot.id)
			? [{ id: shot.id, name: `${String(index + 1).padStart(2, "0")}_${shot.id}.png` }]
			: [],
	);
}

/** A problem with an image's size or alpha channel, or undefined when it can go up. */
export function imageProblem(
	meta: { width?: number; height?: number; hasAlpha?: boolean },
	rule: { width: number; height: number; alpha: boolean },
): string | undefined {
	const wrongSize = meta.width !== rule.width || meta.height !== rule.height;
	const wrongAlpha = meta.hasAlpha === true && !rule.alpha;
	if (!wrongSize && !wrongAlpha) return undefined;
	return `is ${meta.width}×${meta.height}${meta.hasAlpha ? " with alpha" : ""}; Google Play takes ${rule.width}×${rule.height}${rule.alpha ? "" : " with no alpha channel"}`;
}

interface SupplyOptions {
	jsonKeyPath: string;
	metadataPath: string;
	/** Ask Google Play to check the edit and discard it: nothing is saved. */
	validateOnly: boolean;
}

/**
 * `fastlane supply`'s arguments: the listing's text, icon, feature graphic and phone screenshots,
 * and nothing else. Every option that could write anything else is reasoned about here, from
 * `supply/lib/supply/options.rb` and `uploader.rb` (fastlane 2.242.0).
 *
 * Turned off:
 * - `skip_upload_aab`, `skip_upload_apk`: no build goes up. Their defaults are false and supply
 *   would pick up a stray `*.aab` or `*.apk` in the working directory as the file to send.
 * - `skip_upload_changelogs`: a release's notes are the one thing supply writes into a release.
 *   It would write an empty "what's new" over the release's, since the folder has none.
 *
 * Left out, so they keep supply's default of nothing:
 * - `aab`, `aab_paths`, `apk`, `apk_paths`, `mapping`, `mapping_paths`, `obb_*`: binaries and
 *   what goes with them.
 * - `track_promote_to`, `track_promote_release_status`, `track_promote_force`, `rollout`,
 *   `release_status`, `version_code`, `version_name`, `version_codes_to_retain`,
 *   `in_app_update_priority`: with no binary, a promotion or a rollout is the only thing that
 *   changes a track or a release, and each runs only when one of these is set.
 * - `ack_bundle_installation_warning`, `deactivate_on_promote`, `check_superseded_tracks`:
 *   they act on a binary or a promotion.
 *
 * `track` is only where supply looks up the release it attaches the listing's edit to (`TRACK`).
 *
 * `changes_not_sent_for_review` is true. The listing text and images of an app that is live are
 * reviewed by Google before they show; without this a push to `main` that fixes a typo would
 * send the whole app's changes to review at once. With it the edit is saved and waits in Play
 * Console's "Publishing overview" until the maintainer sends it. An app without managed
 * publishing refuses the flag; supply then retries without it (`rescue_changes_not_sent_for_review`
 * defaults to true), which is that app's only way to take the change.
 *
 * `sync_image_upload` stays false, so the screenshots on Google Play are replaced by the ones
 * given, in order, and a screenshot removed from the set does not linger.
 */
export function supplyArgs({ jsonKeyPath, metadataPath, validateOnly }: SupplyOptions): string[] {
	return [
		"supply",
		"--json_key",
		jsonKeyPath,
		"--package_name",
		PACKAGE_NAME,
		"--metadata_path",
		metadataPath,
		"--track",
		TRACK,
		"--skip_upload_aab",
		"true",
		"--skip_upload_apk",
		"true",
		"--skip_upload_changelogs",
		"true",
		"--changes_not_sent_for_review",
		"true",
		...(validateOnly ? ["--validate_only", "true"] : []),
	];
}

/**
 * The program and arguments that run supply. In CI it is the Gemfile's fastlane (`bundle exec`),
 * which asks nothing; locally it is whichever fastlane is on the `PATH`.
 */
export function supplyCommand(
	args: readonly string[],
	ci: boolean,
): { command: string; args: string[] } {
	return ci
		? { command: "bundle", args: ["exec", "fastlane", ...args] }
		: { command: "fastlane", args: [...args] };
}

/**
 * The environment supply runs in. A `SUPPLY_*` variable is another way to give it an option
 * (`SUPPLY_AAB`, `SUPPLY_TRACK_PROMOTE_TO`, ...), so none of the caller's reaches it: the command
 * line above is the whole configuration.
 */
export function supplyEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
	const kept = Object.fromEntries(
		Object.entries(env).filter(
			([name]) => !name.startsWith("SUPPLY_") && name !== "ACK_BUNDLE_INSTALLATION_WARNING",
		),
	);
	return {
		...kept,
		FASTLANE_SKIP_UPDATE_CHECK: "1",
		FASTLANE_HIDE_CHANGELOG: "1",
		// Plain text, so `playOutcome` matches the message however it is coloured.
		FASTLANE_DISABLE_COLORS: "1",
	};
}

/**
 * The service account key: `GOOGLE_PLAY_KEY_PATH`, else `~/.googleplay/service-account.json`.
 */
export function keyPath(env: NodeJS.ProcessEnv, home: string): string {
	const fromEnv = env.GOOGLE_PLAY_KEY_PATH?.trim();
	return fromEnv ? fromEnv : path.join(home, ".googleplay", "service-account.json");
}

/**
 * What a finished supply run means. Google Play answers an edit on an app it does not know with
 * a 404 `Package not found: <package>`, which supply prints as `Google Api Error: notFound:
 * Package not found: co.alibhai.mdxserve.` (`call_google_api` in supply's `client.rb`). That is
 * "the app is not created yet, or its first build has not been uploaded by hand, so the API is
 * not on", and it is the only failure that is not one: every other (a 403 for a key without
 * access, a missing track, a bad image) fails the run. The same 404 also answers a key that was
 * never invited to the app, which the notice says.
 */
export function playOutcome(run: {
	exitCode: number | null;
	output: string;
}): "ok" | "app-missing" | "failed" {
	if (run.exitCode === 0) return "ok";
	return run.output.includes(`Package not found: ${PACKAGE_NAME}`) ? "app-missing" : "failed";
}

/** The notice printed, and the run ended with exit 0, when `playOutcome` is "app-missing". */
export const APP_MISSING_NOTICE = `Google Play has no app ${PACKAGE_NAME} that this service account can see, so nothing was sent. Create the app in Play Console, upload the first build by hand, and invite the service account (AGENTS.md, Play Store listing); then run this again.`;

/** What an upload will send, for the maintainer to read before confirming. */
export function uploadSummary(listing: Listing, images: readonly string[]): string[] {
	const characters = (text: string) => [...text].length;
	return [
		`Package: ${PACKAGE_NAME} (track ${TRACK}, read only: no build, release or changelog is sent)`,
		`title: ${characters(listing.name)} of 30 characters`,
		`short_description: ${characters(listing.shortDescription)} of 80 characters`,
		`full_description: ${characters(listing.fullDescription)} of 4000 characters`,
		...images.map((image) => `image: ${image}`),
	];
}
