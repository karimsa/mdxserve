// `yarn play-store capture`: captures the app's screens for the Google Play set on the Android
// emulator. It builds a release build of apps/mobile with Gradle, installs it on one emulator
// (dark, 9:41, full bars: Android's demo mode), runs maestro/phone.yaml and copies each
// screenshot to captures/<shot>.png. Local only: it needs the Android SDK (docs/designs/android.md
// says where it is: `source "/Volumes/External flash/android/env.sh"`), an emulator and Maestro.
//
//   tsx scripts/capture.ts [--skip-build] [--serial emulator-5554]
//
// --skip-build reuses the last APK in apps/mobile/android/app/build/outputs/apk/release.
// --serial names the emulator; without it the only running emulator is used, else the AVD named
// below is started. Every adb and maestro call names that one device, so a phone on adb is
// never touched: a serial that is not an emulator is refused.
import { execFileSync, spawn, type ExecFileSyncOptions } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { SHOT_IDS, shotById, type ShotId } from "../src/shots.ts";

const storeRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const mobileRoot = path.resolve(storeRoot, "../mobile");
const androidRoot = path.join(mobileRoot, "android");
const capturesDir = path.join(storeRoot, "captures");
const BUNDLE_ID = "co.alibhai.mdxserve";
const APK = path.join(androidRoot, "app/build/outputs/apk/release/app-release.apk");

/** The emulator the capture starts when none is running: a Pixel-class phone, 1080×2424. */
const AVD = "mdxserve";

/**
 * The build the captures are of: a release build, so the developer checks are left out, with a
 * long diagram timeout, since an emulator is slow to start a WebView's web content process.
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

/** adb on one named device: never the default one, which could be a phone. */
function adb(serial: string, ...args: string[]): string {
	return run("adb", ["-s", serial, ...args]);
}

/** The serials of the emulators adb lists, whatever their state, and their state. */
function listedEmulators(): { serial: string; state: string }[] {
	return run("adb", ["devices"])
		.split("\n")
		.slice(1)
		.map((line) => line.trim().split(/\s+/))
		.filter(([serial]) => serial?.startsWith("emulator-"))
		.map(([serial = "", state = ""]) => ({ serial, state }));
}

/** Throws unless `serial` is an emulator: an `emulator-` serial whose kernel says it is qemu. */
function requireEmulator(serial: string): void {
	if (!/^emulator-\d+$/.test(serial))
		throw new Error(
			`${serial} is not an emulator: the capture wipes the app's data and changes the device's settings, so it only runs on one`,
		);
	if (adb(serial, "shell", "getprop", "ro.kernel.qemu").trim() !== "1")
		throw new Error(`${serial} does not report ro.kernel.qemu=1: it is not an emulator`);
}

/** The value after `flag` on the command line, if any. */
function option(flag: string): string | undefined {
	const index = process.argv.indexOf(flag);
	return index === -1 ? undefined : process.argv[index + 1];
}

/** Starts the AVD and waits until it has booted; returns its serial and the process to stop. */
async function startEmulator(): Promise<{ serial: string; stop: () => void }> {
	const avds = run("emulator", ["-list-avds"]).split("\n");
	if (!avds.includes(AVD))
		throw new Error(
			`No Android emulator is running and there is no AVD called ${AVD}. Create it in Android Studio's Device Manager (a Pixel phone, 1080×2424, the newest system image), or with avdmanager create avd -n ${AVD} -k <system image> -d pixel_9, or start your own emulator and pass --serial.`,
		);
	const before = new Set(listedEmulators().map((entry) => entry.serial));
	const child = spawn("emulator", ["-avd", AVD, "-no-snapshot-save", "-no-audio"], {
		stdio: "ignore",
	});
	for (let attempt = 0; attempt < 120; attempt += 1) {
		const started = listedEmulators().find(
			(entry) => !before.has(entry.serial) && entry.state === "device",
		);
		if (started && adb(started.serial, "shell", "getprop", "sys.boot_completed").trim() === "1")
			return { serial: started.serial, stop: () => child.kill() };
		await new Promise((resolve) => setTimeout(resolve, 5000));
	}
	child.kill();
	throw new Error(`The emulator ${AVD} did not finish booting in ten minutes`);
}

/** The emulator the capture uses, and what to do with it afterwards. */
async function pickEmulator(): Promise<{ serial: string; stop: () => void }> {
	const named = option("--serial");
	if (named) {
		requireEmulator(named);
		return { serial: named, stop: () => undefined };
	}
	const running = listedEmulators().filter((entry) => entry.state === "device");
	if (running.length > 1)
		throw new Error(
			`More than one emulator is running (${running.map((entry) => entry.serial).join(", ")}): pass --serial`,
		);
	const only = running[0];
	if (only) {
		requireEmulator(only.serial);
		return { serial: only.serial, stop: () => undefined };
	}
	const started = await startEmulator();
	requireEmulator(started.serial);
	return started;
}

/** `cmd uimode night`'s answer: yes, no or auto. */
function nightMode(serial: string): string {
	return /(yes|no|auto)/.exec(adb(serial, "shell", "cmd", "uimode", "night"))?.[1] ?? "auto";
}

/** One broadcast to the status bar's demo mode. */
function demo(serial: string, command: string, ...extras: string[]): void {
	adb(
		serial,
		"shell",
		"am",
		"broadcast",
		"-a",
		"com.android.systemui.demo",
		"-e",
		"command",
		command,
		...extras,
	);
}

/** The status bar as the App Store set's: 9:41, full Wi-Fi signal, a full battery, no notifications. */
function enterDemoMode(serial: string): void {
	adb(serial, "shell", "settings", "put", "global", "sysui_demo_allowed", "1");
	demo(serial, "enter");
	demo(serial, "clock", "-e", "hhmm", "0941");
	demo(serial, "network", "-e", "wifi", "show", "-e", "level", "4", "-e", "fully", "true");
	// The emulator's own radio shows a "3G" that demo mode cannot change, so the mobile signal is left out.
	demo(serial, "network", "-e", "mobile", "hide");
	demo(serial, "battery", "-e", "level", "100", "-e", "plugged", "false");
	demo(serial, "notifications", "-e", "visible", "false");
}

/** The keys of the notifications the system has posted and not snoozed. */
function activeNotificationKeys(serial: string): string[] {
	const dump = adb(serial, "shell", "dumpsys", "notification", "--noredact");
	return [...dump.matchAll(/NotificationRecord\([^\n]*? key=(\S+?): /g)].map((match) => match[1]);
}

/**
 * Snoozes every active notification for an hour and returns their keys. Demo mode's
 * `notifications visible false` does not hide Android 17's Safety Center "no screen lock"
 * icon, but a snoozed notification has none. The keys hold `|` and `=`, so each goes to the
 * device's shell quoted, whole.
 */
function snoozeNotifications(serial: string): string[] {
	const keys = activeNotificationKeys(serial);
	for (const key of keys) {
		adb(serial, "shell", `cmd notification snooze --for 3600000 '${key}'`);
	}
	const left = activeNotificationKeys(serial);
	if (left.length > 0) {
		throw new Error(
			`Notifications are still active after snoozing, so their icons would show: ${left.join(", ")}`,
		);
	}
	return keys;
}

/** A Gradle release build of the app, in apps/mobile/android. */
function buildApp(): void {
	const env = { ...process.env, ...BUILD_ENV };
	if (!fs.existsSync(androidRoot)) {
		console.log("Generating the Android project (expo prebuild)…");
		run("yarn", ["expo", "prebuild", "--platform", "android"], {
			cwd: mobileRoot,
			env,
			stdio: "inherit",
		});
	}
	console.log("Building the release app (gradlew :app:assembleRelease)…");
	run("./gradlew", [":app:assembleRelease"], { cwd: androidRoot, env, stdio: "inherit" });
}

/** The device's screen, in pixels, as `wm size` reports it. */
function screenSize(serial: string): { width: number; height: number } {
	const match = /(\d+)x(\d+)/.exec(adb(serial, "shell", "wm", "size"));
	if (!match) throw new Error(`${serial}: wm size gave no screen size`);
	return { width: Number(match[1]), height: Number(match[2]) };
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

/** Runs `flow` on `serial` and copies the screenshots it names `shots` into captures/. */
async function runFlow(serial: string, flow: string, shots: readonly ShotId[]): Promise<void> {
	const output = fs.mkdtempSync(path.join(os.tmpdir(), "mdxserve-store-"));
	const screen = screenSize(serial);
	try {
		run(
			"maestro",
			[
				"--device",
				serial,
				"test",
				"--test-output-dir",
				output,
				path.join(storeRoot, "maestro", flow),
			],
			{ stdio: "inherit", env: { ...process.env, ANDROID_SERIAL: serial } },
		);
		const taken = screenshotsIn(output);
		for (const id of shots) {
			const file = taken.get(id);
			if (!file) throw new Error(`${flow} took no screenshot called ${id}`);
			const expected = shotById(id).device.screen;
			const meta = await sharp(file).metadata();
			if (meta.width !== screen.width || meta.height !== screen.height)
				throw new Error(
					`${id}: captured ${meta.width}×${meta.height}, but ${serial}'s screen is ${screen.width}×${screen.height}`,
				);
			if (screen.width !== expected.width || screen.height !== expected.height)
				throw new Error(
					`${id}: ${serial}'s screen is ${screen.width}×${screen.height}, the shot's phone is ${expected.width}×${expected.height} (src/shots.ts)`,
				);
			fs.copyFileSync(file, path.join(capturesDir, `${id}.png`));
			console.log(`captures/${id}.png`);
		}
	} finally {
		fs.rmSync(output, { recursive: true, force: true });
	}
}

/** Installs the build on `serial` from scratch, so the app opens on its first screen. */
function install(serial: string): void {
	if (!fs.existsSync(APK)) throw new Error(`No build at ${APK}: run without --skip-build`);
	try {
		adb(serial, "uninstall", BUNDLE_ID);
	} catch {
		// Not installed yet.
	}
	adb(serial, "install", APK);
}

async function main() {
	fs.mkdirSync(capturesDir, { recursive: true });
	if (!process.argv.includes("--skip-build")) buildApp();
	const { serial, stop } = await pickEmulator();
	console.log(`Capturing on ${serial}`);
	const appearance = nightMode(serial);
	let snoozed: string[] = [];
	try {
		adb(serial, "shell", "cmd", "uimode", "night", "yes");
		enterDemoMode(serial);
		install(serial);
		snoozed = snoozeNotifications(serial);
		await runFlow(serial, "phone.yaml", SHOT_IDS);
	} finally {
		for (const key of snoozed) adb(serial, "shell", `cmd notification unsnooze '${key}'`);
		demo(serial, "exit");
		adb(serial, "shell", "settings", "put", "global", "sysui_demo_allowed", "0");
		adb(serial, "shell", "cmd", "uimode", "night", appearance);
		stop();
	}
}

await main();
