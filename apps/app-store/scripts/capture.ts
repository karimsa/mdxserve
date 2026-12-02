// `yarn app-store capture`: captures the app's screens for the App Store set on the iOS simulator.
// It builds a Release build of apps/mobile, installs it on an iPhone 17 Pro, an iPhone Duo and an
// iPad Pro 13-inch (M5) simulator in turn (dark, 9:41, full bars), runs maestro/iphone.yaml,
// maestro/duo.yaml and maestro/ipad.yaml, and copies each screenshot to captures/<shot>.png. The
// flows take the same screens, so every iPhone shot has a Duo version on the folded Duo's outer
// display (duo-outer is the diagram's) and an iPad version, in portrait.
// The simulator cannot be unfolded from the command line, so captures/duo-inner.png is a
// screenshot from a device. Local only: it needs Xcode, the iOS simulator runtimes and Maestro.
//
//   tsx scripts/capture.ts [--skip-build] [--only iphone|duo|ipad]
//
// --skip-build reuses the last build in apps/mobile/ios/build; --only runs one device's flow.
import { execFileSync, type ExecFileSyncOptions } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { SHOTS, type ShotId } from "../src/shots.ts";

const storeRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const mobileRoot = path.resolve(storeRoot, "../mobile");
const iosRoot = path.join(mobileRoot, "ios");
const capturesDir = path.join(storeRoot, "captures");
const BUNDLE_ID = "co.alibhai.mdxserve";
const APP = path.join(iosRoot, "build/Build/Products/Release-iphonesimulator/mdxserve.app");

/** The simulators the capture uses, created on first use. */
const IPHONE = {
	name: "mdxserve store iPhone 17 Pro",
	type: "com.apple.CoreSimulator.SimDeviceType.iPhone-17-Pro",
};
/** It boots folded, and nothing outside the simulator's own window unfolds it. */
const DUO = {
	name: "mdxserve store iPhone Duo",
	type: "com.apple.CoreSimulator.SimDeviceType.iPhone-Duo",
};
/** It boots in portrait, the orientation the iPad shots are in. */
const IPAD = {
	name: "mdxserve store iPad Pro 13-inch (M5)",
	type: "com.apple.CoreSimulator.SimDeviceType.iPad-Pro-13-inch-M5-12GB",
};

/**
 * The build the captures are of: a release build, so the developer checks are left out, with a
 * long diagram timeout, since the simulator is slow to start a WebView's web content process.
 */
const BUILD_ENV = {
	EXPO_PUBLIC_APP_VARIANT: "release",
	EXPO_PUBLIC_DIAGRAM_TIMEOUT_MS: "60000",
	CI: "1",
};

function run(command: string, args: string[], options: ExecFileSyncOptions = {}): string {
	return execFileSync(command, args, {
		encoding: "utf8",
		stdio: ["ignore", "pipe", "inherit"],
		...options,
	}) as string;
}

function simctl(...args: string[]): string {
	return run("xcrun", ["simctl", ...args]);
}

interface SimDevice {
	udid: string;
	name: string;
	state: string;
	isAvailable: boolean;
}

/** The newest available iOS runtime that can run `deviceType`. */
function runtimeFor(deviceType: string): string {
	const { runtimes } = JSON.parse(simctl("list", "runtimes", "-j")) as {
		runtimes: {
			identifier: string;
			version: string;
			isAvailable: boolean;
			platform?: string;
			supportedDeviceTypes?: { identifier: string }[];
		}[];
	};
	const usable = runtimes.filter(
		(runtime) =>
			runtime.isAvailable &&
			runtime.supportedDeviceTypes?.some((type) => type.identifier === deviceType),
	);
	const newest = usable.sort((first, second) =>
		second.version.localeCompare(first.version, undefined, { numeric: true }),
	)[0];
	if (!newest)
		throw new Error(
			`No installed iOS simulator runtime runs ${deviceType}. Install one with xcodebuild -downloadPlatform iOS.`,
		);
	return newest.identifier;
}

/** Our own simulator of `type`, created if there is none, booted, dark, at 9:41 with full bars. */
function prepareSimulator({ name, type }: { name: string; type: string }): string {
	const { devices } = JSON.parse(simctl("list", "devices", "-j")) as {
		devices: Record<string, SimDevice[]>;
	};
	const existing = Object.values(devices)
		.flat()
		.find((device) => device.name === name && device.isAvailable);
	const udid = existing?.udid ?? simctl("create", name, type, runtimeFor(type)).trim();
	if (existing?.state !== "Booted") simctl("boot", udid);
	// The first boot of a new simulator migrates data for minutes; bootstatus waits it out.
	run("xcrun", ["simctl", "bootstatus", udid], { timeout: 600_000 });
	simctl("ui", udid, "appearance", "dark");
	simctl(
		"status_bar",
		udid,
		"override",
		"--time",
		"9:41",
		"--dataNetwork",
		"wifi",
		"--wifiMode",
		"active",
		"--wifiBars",
		"3",
		"--cellularMode",
		"active",
		"--cellularBars",
		"4",
		"--batteryState",
		"charged",
		"--batteryLevel",
		"100",
	);
	return udid;
}

/** A Release build of the app for the simulator, in apps/mobile/ios/build. */
function buildApp(): void {
	const env = { ...process.env, ...BUILD_ENV };
	console.log("Generating the iOS project (expo prebuild)…");
	run("yarn", ["expo", "prebuild", "--platform", "ios"], {
		cwd: mobileRoot,
		env,
		stdio: "inherit",
	});
	console.log("Building the Release app for the simulator (xcodebuild)…");
	run(
		"xcodebuild",
		[
			"-workspace",
			"mdxserve.xcworkspace",
			"-scheme",
			"mdxserve",
			"-configuration",
			"Release",
			"-sdk",
			"iphonesimulator",
			"-destination",
			"generic/platform=iOS Simulator",
			"-derivedDataPath",
			"build",
			"ONLY_ACTIVE_ARCH=YES",
			`ARCHS=${os.arch() === "arm64" ? "arm64" : "x86_64"}`,
			"-quiet",
			"build",
		],
		{ cwd: iosRoot, env, stdio: "inherit" },
	);
}

/** Every file called `<name>.png` under `dir`, by name. */
function screenshotsIn(dir: string): Map<string, string> {
	const found = new Map<string, string>();
	for (const entry of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) {
		if (entry.isFile() && entry.name.endsWith(".png"))
			found.set(path.basename(entry.name, ".png"), path.join(entry.parentPath, entry.name));
	}
	return found;
}

/** Runs `flow` on `udid` and copies the screenshots it names `shots` into captures/. */
async function runFlow(udid: string, flow: string, shots: readonly ShotId[]): Promise<void> {
	const output = fs.mkdtempSync(path.join(os.tmpdir(), "mdxserve-store-"));
	try {
		run(
			"maestro",
			[
				"--device",
				udid,
				"test",
				"--test-output-dir",
				output,
				path.join(storeRoot, "maestro", flow),
			],
			{
				stdio: "inherit",
				env: { ...process.env, MAESTRO_DRIVER_STARTUP_TIMEOUT: "600000" },
			},
		);
		const taken = screenshotsIn(output);
		for (const id of shots) {
			const file = taken.get(id);
			if (!file) throw new Error(`${flow} took no screenshot called ${id}`);
			const shot = SHOTS.find((candidate) => candidate.id === id);
			const meta = await sharp(file).metadata();
			if (
				shot &&
				(meta.width !== shot.device.screen.width || meta.height !== shot.device.screen.height)
			)
				throw new Error(
					`${id}: captured ${meta.width}×${meta.height}, expected ${shot.device.screen.width}×${shot.device.screen.height}`,
				);
			fs.copyFileSync(file, path.join(capturesDir, `${id}.png`));
			console.log(`captures/${id}.png`);
		}
	} finally {
		fs.rmSync(output, { recursive: true, force: true });
	}
}

/** Installs the build on `udid` from scratch, so the app opens on its first screen. */
function install(udid: string): void {
	if (!fs.existsSync(APP)) throw new Error(`No build at ${APP}: run without --skip-build`);
	try {
		simctl("uninstall", udid, BUNDLE_ID);
	} catch {
		// Not installed yet.
	}
	simctl("install", udid, APP);
}

/** The value after `flag` on the command line, if any. */
function option(flag: string): string | undefined {
	const index = process.argv.indexOf(flag);
	return index === -1 ? undefined : process.argv[index + 1];
}

/**
 * Installs the build on our simulator of `device`, runs `flow` and shuts the simulator down
 * again: a booted simulator holds gigabytes of the system disk.
 */
async function captureOn(
	device: { name: string; type: string },
	flow: string,
	shots: readonly ShotId[],
): Promise<void> {
	const udid = prepareSimulator(device);
	try {
		install(udid);
		await runFlow(udid, flow, shots);
	} finally {
		simctl("shutdown", udid);
	}
}

async function main() {
	const only = option("--only");
	if (only !== undefined && only !== "iphone" && only !== "duo" && only !== "ipad")
		throw new Error(`--only takes iphone, duo or ipad, not ${only}`);
	const runs = (device: string) => only === undefined || only === device;
	fs.mkdirSync(capturesDir, { recursive: true });
	if (!process.argv.includes("--skip-build")) buildApp();
	if (runs("iphone"))
		await captureOn(IPHONE, "iphone.yaml", ["reader", "diagram", "data", "comments"]);
	if (runs("duo"))
		await captureOn(DUO, "duo.yaml", ["duo-reader", "duo-outer", "duo-data", "duo-comments"]);
	if (runs("ipad"))
		await captureOn(IPAD, "ipad.yaml", [
			"ipad-reader",
			"ipad-diagram",
			"ipad-data",
			"ipad-comments",
		]);
	if (runs("duo") && !fs.existsSync(path.join(capturesDir, "duo-inner.png")))
		console.log(
			"captures/duo-inner.png is missing: take it on an unfolded iPhone Duo (2853×2007, the diagram full screen) and drop it in.",
		);
}

await main();
