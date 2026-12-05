import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseListing } from "../src/listing";
import { SHOTS, type ShotId } from "../src/shots";
import {
	imageProblem,
	keyPath,
	PACKAGE_NAME,
	playOutcome,
	supplyArgs,
	supplyCommand,
	supplyEnv,
	supplyMetadata,
	supplyScreenshots,
	TRACK,
	uploadSummary,
} from "../src/supply";

const here = path.dirname(fileURLToPath(import.meta.url));
const listing = parseListing(fs.readFileSync(path.join(here, "../listing.md"), "utf8"));

/** The value after `flag` in `args`. */
function flag(args: string[], name: string): string | undefined {
	const index = args.indexOf(name);
	return index === -1 ? undefined : args[index + 1];
}

const paths = { jsonKeyPath: "/k.json", metadataPath: "/m" };

describe("supplyMetadata", () => {
	it("maps the listing's three texts to supply's files, byte for byte", () => {
		expect(supplyMetadata(listing)).toEqual(
			new Map([
				["en-US/title.txt", listing.name],
				["en-US/short_description.txt", listing.shortDescription],
				["en-US/full_description.txt", listing.fullDescription],
			]),
		);
	});

	it("writes no changelog, video or other field supply could send", () => {
		for (const file of supplyMetadata(listing).keys())
			expect(file).toMatch(/^en-US\/(title|short_description|full_description)\.txt$/);
	});
});

describe("supplyScreenshots", () => {
	const all = new Set<ShotId>(SHOTS.map((shot) => shot.id));

	it("numbers each committed shot by its place in the set", () => {
		expect(supplyScreenshots(all)).toEqual([
			{ id: "reader", name: "01_reader.png" },
			{ id: "comments", name: "02_comments.png" },
			{ id: "diagram", name: "03_diagram.png" },
			{ id: "data", name: "04_data.png" },
		]);
	});

	it("sorts as plain strings, which is how supply reads them, in the set's order", () => {
		const names = supplyScreenshots(all).map((file) => file.name);
		expect([...names].sort()).toEqual(names);
		expect(names.map((name) => name.replace(/^\d+_|\.png$/g, ""))).toEqual(
			SHOTS.map((shot) => shot.id),
		);
	});

	it("leaves out a shot with no committed image and keeps the others' positions", () => {
		expect(supplyScreenshots(new Set<ShotId>(["reader", "data"]))).toEqual([
			{ id: "reader", name: "01_reader.png" },
			{ id: "data", name: "04_data.png" },
		]);
		expect(supplyScreenshots(new Set())).toEqual([]);
	});
});

describe("imageProblem", () => {
	const rule = { width: 1024, height: 500, alpha: false };

	it("accepts the exact size with no alpha", () => {
		expect(imageProblem({ width: 1024, height: 500, hasAlpha: false }, rule)).toBeUndefined();
	});

	it("refuses a wrong size and an alpha channel where none is allowed", () => {
		expect(imageProblem({ width: 1024, height: 501, hasAlpha: false }, rule)).toMatch(/1024×501/);
		expect(imageProblem({ width: 1024, height: 500, hasAlpha: true }, rule)).toMatch(/with alpha/);
	});

	it("lets the icon keep its alpha channel", () => {
		expect(
			imageProblem(
				{ width: 512, height: 512, hasAlpha: true },
				{ width: 512, height: 512, alpha: true },
			),
		).toBeUndefined();
	});
});

describe("supplyArgs", () => {
	/** Options that upload a binary, move a release or a track, or write notes. */
	const forbidden = [
		"--aab",
		"--aab_paths",
		"--apk",
		"--apk_paths",
		"--mapping",
		"--mapping_paths",
		"--track_promote_to",
		"--track_promote_release_status",
		"--track_promote_force",
		"--rollout",
		"--release_status",
		"--version_code",
		"--version_name",
		"--version_codes_to_retain",
		"--in_app_update_priority",
		"--obb_main_references_version",
		"--obb_patch_references_version",
		"--sync_image_upload",
		"--skip_upload_metadata",
		"--skip_upload_images",
		"--skip_upload_screenshots",
	];

	for (const validateOnly of [true, false]) {
		it(`never uploads a build, changes a release or a track, or writes a changelog (validateOnly ${validateOnly})`, () => {
			const args = supplyArgs({ ...paths, validateOnly });
			expect(args[0]).toBe("supply");
			expect(flag(args, "--skip_upload_aab")).toBe("true");
			expect(flag(args, "--skip_upload_apk")).toBe("true");
			expect(flag(args, "--skip_upload_changelogs")).toBe("true");
			for (const name of forbidden) expect(args, name).not.toContain(name);
		});
	}

	it("names the package, the key, the folder and the read-only track", () => {
		const args = supplyArgs({ ...paths, validateOnly: false });
		expect(flag(args, "--package_name")).toBe(PACKAGE_NAME);
		expect(PACKAGE_NAME).toBe("co.alibhai.mdxserve");
		expect(flag(args, "--json_key")).toBe("/k.json");
		expect(flag(args, "--metadata_path")).toBe("/m");
		expect(flag(args, "--track")).toBe(TRACK);
	});

	it("keeps the listing's edit out of review until the maintainer sends it", () => {
		expect(
			flag(supplyArgs({ ...paths, validateOnly: false }), "--changes_not_sent_for_review"),
		).toBe("true");
	});

	it("validates only in the validation pass", () => {
		expect(flag(supplyArgs({ ...paths, validateOnly: true }), "--validate_only")).toBe("true");
		expect(supplyArgs({ ...paths, validateOnly: false })).not.toContain("--validate_only");
	});

	it("reads the same track as the EAS submit entry, which sends builds there", () => {
		const eas = JSON.parse(fs.readFileSync(path.join(here, "../../mobile/eas.json"), "utf8"));
		expect(eas.submit.production.android.track).toBe(TRACK);
	});
});

describe("supplyCommand", () => {
	const args = ["supply", "--track", "internal"];

	it("runs the Gemfile's fastlane in CI and the one on the PATH locally", () => {
		expect(supplyCommand(args, true)).toEqual({
			command: "bundle",
			args: ["exec", "fastlane", ...args],
		});
		expect(supplyCommand(args, false)).toEqual({ command: "fastlane", args });
	});
});

describe("supplyEnv", () => {
	it("hands supply no option of the caller's through SUPPLY_* variables", () => {
		const env = supplyEnv({
			PATH: "/bin",
			SUPPLY_AAB: "/x.aab",
			SUPPLY_TRACK_PROMOTE_TO: "production",
			ACK_BUNDLE_INSTALLATION_WARNING: "true",
		});
		expect(env.PATH).toBe("/bin");
		expect(Object.keys(env).filter((name) => name.startsWith("SUPPLY_"))).toEqual([]);
		expect(env.ACK_BUNDLE_INSTALLATION_WARNING).toBeUndefined();
		expect(env.FASTLANE_SKIP_UPDATE_CHECK).toBe("1");
	});
});

describe("keyPath", () => {
	it("is GOOGLE_PLAY_KEY_PATH when set", () => {
		expect(keyPath({ GOOGLE_PLAY_KEY_PATH: "/run/key.json" }, "/home/me")).toBe("/run/key.json");
	});

	it("is ~/.googleplay/service-account.json otherwise, also for an empty variable", () => {
		expect(keyPath({}, "/home/me")).toBe("/home/me/.googleplay/service-account.json");
		expect(keyPath({ GOOGLE_PLAY_KEY_PATH: "  " }, "/home/me")).toBe(
			"/home/me/.googleplay/service-account.json",
		);
	});
});

describe("playOutcome", () => {
	const missing =
		"[00:00:01]: Google Api Error: notFound: Package not found: co.alibhai.mdxserve. - Package not found: co.alibhai.mdxserve.";

	it("is ok when supply succeeded", () => {
		expect(playOutcome({ exitCode: 0, output: "Successfully finished the upload" })).toBe("ok");
	});

	it("reads Google Play's 'Package not found' for this package as an app not created yet", () => {
		expect(playOutcome({ exitCode: 1, output: missing })).toBe("app-missing");
	});

	it("fails on every other error, including a package that is another app's", () => {
		for (const output of [
			"Google Api Error: forbidden: The caller does not have permission",
			"Google Api Error: notFound: Package not found: com.other.app.",
			"Unable to find the requested track - 'internal'",
			"More than one release found in this track.",
			"",
		])
			expect(playOutcome({ exitCode: 1, output }), output).toBe("failed");
		expect(playOutcome({ exitCode: null, output: missing })).toBe("app-missing");
	});

	it("never calls a run that succeeded a missing app", () => {
		expect(playOutcome({ exitCode: 0, output: missing })).toBe("ok");
	});
});

describe("uploadSummary", () => {
	it("gives each text's length and lists the images", () => {
		const lines = uploadSummary(listing, ["icon.png", "phoneScreenshots/01_reader.png"]);
		expect(lines[0]).toContain(PACKAGE_NAME);
		expect(lines.join("\n")).toContain(
			`short_description: ${[...listing.shortDescription].length} of 80`,
		);
		expect(lines).toContain("image: icon.png");
		expect(lines).toContain("image: phoneScreenshots/01_reader.png");
	});
});
