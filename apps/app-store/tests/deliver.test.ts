import { generateKeyPairSync, verify } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import {
	apiToken,
	deliverArgs,
	deliverScreenshots,
	requestedVersion,
	syncPlan,
} from "../src/deliver";
import { SHOTS, type ShotId } from "../src/shots";

const committedDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "../screenshots");

/** The value after `flag` in `args`. */
function flag(args: string[], name: string): string | undefined {
	const index = args.indexOf(name);
	return index === -1 ? undefined : args[index + 1];
}

describe("deliverScreenshots", () => {
	it("leaves out a shot with no committed image and keeps the others' positions", () => {
		const committed = new Set<ShotId>(["reader", "comments", "diagram", "data", "duo-outer"]);
		expect(deliverScreenshots(committed)).toEqual([
			{ id: "reader", name: "1_reader.png" },
			{ id: "comments", name: "2_comments.png" },
			{ id: "diagram", name: "3_diagram.png" },
			{ id: "data", name: "4_data.png" },
			{ id: "duo-outer", name: "6_duo-outer.png" },
		]);
	});

	it("uploads nothing when nothing is committed", () => {
		expect(deliverScreenshots(new Set())).toEqual([]);
	});
});

describe("the committed screenshots", () => {
	it("are each a shot of the set, at its exact App Store size, with no alpha channel", async () => {
		const files = fs.readdirSync(committedDir).filter((file) => file.endsWith(".png"));
		expect(files.length).toBeGreaterThan(0);
		for (const file of files) {
			const shot = SHOTS.find((candidate) => `${candidate.id}.png` === file);
			expect(shot, `${file} is not a shot`).toBeDefined();
			const meta = await sharp(path.join(committedDir, file)).metadata();
			expect({ width: meta.width, height: meta.height }, file).toEqual(shot?.canvas);
			expect(meta.hasAlpha, file).toBe(false);
		}
	});
});

describe("deliverArgs", () => {
	const paths = { apiKeyPath: "/k.json", metadataPath: "/m", screenshotsPath: "/s" };

	it("never uploads a build, changes the version, runs precheck, submits or releases", () => {
		for (const ci of [false, true]) {
			const args = deliverArgs({ ...paths, ci });
			expect(args[0]).toBe("deliver");
			expect(flag(args, "--skip_binary_upload")).toBe("true");
			expect(flag(args, "--skip_app_version_update")).toBe("true");
			expect(flag(args, "--submit_for_review")).toBe("false");
			expect(flag(args, "--run_precheck_before_submit")).toBe("false");
			expect(flag(args, "--automatic_release")).toBe("false");
			expect(flag(args, "--overwrite_screenshots")).toBe("true");
			expect(args).not.toContain("--ipa");
			expect(args).not.toContain("--pkg");
			// --app_version would rename the version deliver edits to match it.
			expect(args).not.toContain("--app_version");
			expect(flag(args, "--api_key_path")).toBe("/k.json");
			expect(flag(args, "--metadata_path")).toBe("/m");
			expect(flag(args, "--screenshots_path")).toBe("/s");
		}
	});

	it("skips the HTML preview prompt in CI only", () => {
		expect(flag(deliverArgs({ ...paths, ci: true }), "--force")).toBe("true");
		expect(deliverArgs({ ...paths, ci: false })).not.toContain("--force");
	});
});

describe("syncPlan on a push (no version asked for)", () => {
	it("uploads to a version being prepared", () => {
		expect(
			syncPlan([
				{ versionString: "1.0", state: "READY_FOR_DISTRIBUTION" },
				{ versionString: "1.1", state: "PREPARE_FOR_SUBMISSION" },
			]),
		).toEqual({ kind: "upload", version: "1.1", state: "PREPARE_FOR_SUBMISSION" });
	});

	it("skips a rejected or pulled version: only a draft is synced", () => {
		for (const state of ["REJECTED", "DEVELOPER_REJECTED", "METADATA_REJECTED", "INVALID_BINARY"])
			expect(syncPlan([{ versionString: "1.0", state }]).kind).toBe("skip");
	});

	it("skips when the only version is live or in review", () => {
		for (const state of ["READY_FOR_DISTRIBUTION", "IN_REVIEW", "PENDING_DEVELOPER_RELEASE"]) {
			const plan = syncPlan([{ versionString: "1.0", state }]);
			expect(plan.kind).toBe("skip");
		}
		expect(syncPlan([]).kind).toBe("skip");
	});

	it("skips when the version deliver would edit is waiting for review", () => {
		const plan = syncPlan([
			{ versionString: "1.0", state: "READY_FOR_DISTRIBUTION" },
			{ versionString: "1.1", state: "WAITING_FOR_REVIEW" },
		]);
		expect(plan).toMatchObject({ kind: "skip", reason: expect.stringContaining("1.1") });
	});

	it("picks the newest version deliver would edit, comparing versions numerically", () => {
		expect(
			syncPlan([
				{ versionString: "1.10", state: "PREPARE_FOR_SUBMISSION" },
				{ versionString: "1.9", state: "WAITING_FOR_REVIEW" },
			]),
		).toMatchObject({ kind: "upload", version: "1.10" });
	});
});

describe("syncPlan on a manual run with a version", () => {
	const live = { versionString: "0.6.0", state: "READY_FOR_DISTRIBUTION" };

	it("uploads to the version asked for when it is the one deliver edits and is editable", () => {
		for (const state of [
			"PREPARE_FOR_SUBMISSION",
			"REJECTED",
			"METADATA_REJECTED",
			"DEVELOPER_REJECTED",
			"INVALID_BINARY",
		])
			expect(syncPlan([live, { versionString: "0.7.0", state }], "0.7.0")).toEqual({
				kind: "upload",
				version: "0.7.0",
				state,
			});
	});

	it("fails when the version does not exist", () => {
		const plan = syncPlan(
			[live, { versionString: "0.7.0", state: "PREPARE_FOR_SUBMISSION" }],
			"0.8.0",
		);
		expect(plan).toMatchObject({
			kind: "fail",
			reason: expect.stringContaining("no iOS version 0.8.0"),
		});
		expect(syncPlan([], "0.7.0").kind).toBe("fail");
	});

	it("fails when the version is waiting for review, in review or live", () => {
		for (const state of [
			"WAITING_FOR_REVIEW",
			"IN_REVIEW",
			"PENDING_DEVELOPER_RELEASE",
			"READY_FOR_DISTRIBUTION",
		])
			expect(syncPlan([{ versionString: "0.7.0", state }], "0.7.0")).toMatchObject({
				kind: "fail",
				reason: expect.stringContaining(state),
			});
	});

	it("fails when deliver would edit a newer version instead", () => {
		const plan = syncPlan(
			[
				{ versionString: "0.7.0", state: "REJECTED" },
				{ versionString: "0.8.0", state: "PREPARE_FOR_SUBMISSION" },
			],
			"0.7.0",
		);
		expect(plan).toMatchObject({ kind: "fail", reason: expect.stringContaining("0.8.0") });
	});
});

describe("requestedVersion", () => {
	it("is undefined when no version is given", () => {
		expect(requestedVersion(undefined)).toBeUndefined();
		expect(requestedVersion("")).toBeUndefined();
		expect(requestedVersion("  ")).toBeUndefined();
	});

	it("takes one to three dot-separated numbers", () => {
		expect(requestedVersion("1")).toBe("1");
		expect(requestedVersion(" 0.7.0 ")).toBe("0.7.0");
		expect(requestedVersion("10.2")).toBe("10.2");
	});

	it("refuses anything else", () => {
		for (const value of ["v0.7.0", "0.7.0.1", "0.7.0-rc.1", "0..7", "0.7.0; rm -rf /", "$(id)"])
			expect(() => requestedVersion(value), value).toThrow(/not an App Store version string/);
	});
});

describe("apiToken", () => {
	it("signs an ES256 JWT for App Store Connect that lives ten minutes", () => {
		const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
		const key = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
		const token = apiToken({ key_id: "KEY123", issuer_id: "issuer-uuid", key }, 1_000_000_000);
		const [header, payload, signature] = token.split(".");
		const decode = (part: string) => JSON.parse(Buffer.from(part, "base64url").toString());
		expect(decode(header)).toEqual({ alg: "ES256", kid: "KEY123", typ: "JWT" });
		expect(decode(payload)).toEqual({
			iss: "issuer-uuid",
			iat: 1_000_000,
			exp: 1_000_600,
			aud: "appstoreconnect-v1",
		});
		expect(
			verify(
				"SHA256",
				Buffer.from(`${header}.${payload}`),
				{ key: publicKey, dsaEncoding: "ieee-p1363" },
				Buffer.from(signature, "base64url"),
			),
		).toBe(true);
	});
});
