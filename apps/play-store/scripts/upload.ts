// `yarn play-store upload`: sends the listing's text, icon, feature graphic and phone screenshots
// to Google Play with fastlane supply, after `yarn play-store metadata` has written them. It
// never uploads a build, never creates or changes a release or a track and never writes a
// changelog (`src/supply.ts` has the command and the reasoning for each option).
//
// The service account key is the JSON file Google Cloud gives, at $GOOGLE_PLAY_KEY_PATH or
// ~/.googleplay/service-account.json.
//
// Locally it runs the fastlane on the PATH twice. The first pass has supply validate the edit with
// Google Play and discard it; the script then prints what it will send and asks on the terminal.
// Only a "y" runs the second pass, which saves it. With PLAY_STORE_CI=1 (the Play Store sync
// workflow) it runs `bundle exec fastlane` from this workspace's Gemfile, asks nothing, runs the
// saving pass only and prints its notice as a GitHub annotation.
//
// When Google Play answers that the app does not exist (nothing has been uploaded by hand yet),
// it prints a notice and exits 0 with nothing sent. Any other failure fails the run.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { parseListing } from "../src/listing.ts";
import {
	APP_MISSING_NOTICE,
	keyPath,
	playOutcome,
	supplyArgs,
	supplyCommand,
	supplyEnv,
	uploadSummary,
} from "../src/supply.ts";

const storeRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const metadataDir = path.join(storeRoot, "fastlane-metadata", "android");
const ci = process.env.PLAY_STORE_CI === "1";

function notice(message: string): void {
	console.log(ci ? `::notice title=Play Store sync::${message}` : message);
}

/** Every image under `dir`, relative to it, in the order supply reads them. */
function imagesUnder(dir: string): string[] {
	return fs
		.readdirSync(dir, { recursive: true, withFileTypes: true })
		.filter((entry) => entry.isFile())
		.map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)))
		.sort();
}

/** Runs supply, showing its output as it comes and returning it for `playOutcome`. */
function runSupply(args: string[]): Promise<{ exitCode: number | null; output: string }> {
	const { command, args: commandArgs } = supplyCommand(args, ci);
	return new Promise((resolve, reject) => {
		const child = spawn(command, commandArgs, {
			cwd: storeRoot,
			env: supplyEnv(process.env),
			stdio: ["ignore", "pipe", "pipe"],
		});
		let output = "";
		child.stdout.on("data", (chunk: Buffer) => {
			output += chunk;
			process.stdout.write(chunk);
		});
		child.stderr.on("data", (chunk: Buffer) => {
			output += chunk;
			process.stderr.write(chunk);
		});
		child.on("error", reject);
		child.on("close", (exitCode) => resolve({ exitCode, output }));
	});
}

/** Runs one pass; ends the process with exit 0 and a notice when the app does not exist yet. */
async function pass(args: string[], what: string): Promise<void> {
	const run = await runSupply(args);
	const outcome = playOutcome(run);
	if (outcome === "app-missing") {
		notice(APP_MISSING_NOTICE);
		process.exit(0);
	}
	if (outcome === "failed")
		throw new Error(`fastlane supply failed (exit ${run.exitCode}) while ${what}`);
}

async function confirm(question: string): Promise<boolean> {
	const terminal = readline.createInterface({ input: process.stdin, output: process.stdout });
	try {
		return (await terminal.question(question)).trim().toLowerCase() === "y";
	} finally {
		terminal.close();
	}
}

async function main() {
	const jsonKeyPath = keyPath(process.env, os.homedir());
	if (!fs.existsSync(jsonKeyPath))
		throw new Error(
			`No Google Play service account key at ${jsonKeyPath}. Create a service account in Google Cloud (IAM and admin, Service accounts), make a JSON key for it, invite its email in Play Console (Users and permissions) and save the key there, or set GOOGLE_PLAY_KEY_PATH. AGENTS.md, Play Store listing, has the steps.`,
		);
	if (!fs.existsSync(metadataDir))
		throw new Error(`${metadataDir} is missing: run yarn play-store metadata`);

	const paths = { jsonKeyPath, metadataPath: metadataDir };
	if (!ci) {
		console.log("Validating the listing with Google Play (nothing is saved)...");
		await pass(supplyArgs({ ...paths, validateOnly: true }), "validating the listing");
		const listing = parseListing(fs.readFileSync(path.join(storeRoot, "listing.md"), "utf8"));
		console.log(`\nGoogle Play accepts this. It will be sent:\n`);
		for (const line of uploadSummary(
			listing,
			imagesUnder(path.join(metadataDir, "en-US", "images")),
		))
			console.log(`  ${line}`);
		if (!(await confirm("\nSend it to Google Play? [y/N] "))) {
			console.log("Nothing was sent.");
			return;
		}
	}
	await pass(supplyArgs({ ...paths, validateOnly: false }), "sending the listing");
	notice("Sent the Google Play listing.");
}

await main();
