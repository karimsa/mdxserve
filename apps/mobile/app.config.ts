import { execFileSync } from "node:child_process";
import type { ExpoConfig } from "expo/config";
import { AndroidConfig, withAndroidManifest } from "expo/config-plugins";
import lockup from "./src/opening/lockup.json";
import cli from "../../packages/server/package.json";

// The logo's tile: the <rect> fill in apps/web/src/public/favicon.svg, the same colour
// `yarn mobile icon` fills assets/icon.png with.
const tileColor = "#0c1a2b";

/**
 * The commit the JavaScript bundle is built from, for the About screen: EAS Build names it, and
 * elsewhere (Metro for Expo Go or a development build, `expo export`) git does, marked when the
 * working tree had changes when the config was read. Undefined where neither knows.
 */
function sourceCommit(): string | undefined {
	const fromEas = process.env.EAS_BUILD_GIT_COMMIT_HASH;
	if (fromEas) return fromEas.slice(0, 12);
	try {
		const git = (...args: string[]) =>
			execFileSync("git", args, { cwd: __dirname, encoding: "utf8", stdio: "pipe" }).trim();
		const commit = git("rev-parse", "--short=12", "HEAD");
		return git("status", "--porcelain") === "" ? commit : `${commit} (with local changes)`;
	} catch {
		return undefined;
	}
}

/**
 * A release build (TestFlight, the App Store): eas.json sets `EXPO_PUBLIC_APP_VARIANT` to
 * "release" for the `preview` and `production` profiles. It leaves out what only developers use
 * (the sample server's Developer checks, which src/sample-server/data.ts leaves out of the
 * bundle, and here the development build's URL scheme); Metro for Expo Go and the `development`
 * profile keep everything.
 */
const release = process.env.EXPO_PUBLIC_APP_VARIANT === "release";

const config: ExpoConfig = {
	name: "mdxserve",
	slug: "mdxserve",
	owner: "karimsa",
	// The app is released with the CLI (`@karimsa/mdxserve`) and carries its version, which
	// `npm version` in packages/server sets for each release (AGENTS.md, Releasing), without a
	// release candidate's suffix: `0.9.0-rc.1` is an npm release only, and iOS takes three
	// numbers and nothing else, so the app built from it is `0.9.0`. The build number is EAS's
	// own (`appVersionSource: "remote"`, `autoIncrement`).
	version: cli.version.split(/[-+]/)[0],
	orientation: "portrait",
	scheme: "mdxserve",
	userInterfaceStyle: "automatic",
	// assets/icon.png, assets/mark.png and the launch images (assets/opening-*.png) are rendered
	// from the project logo by `yarn mobile icon` (scripts/render-icon.mjs). Expo Go keeps its own
	// home screen icon and launch screen; a development or TestFlight build shows these.
	icon: "./assets/icon.png",
	ios: {
		bundleIdentifier: "co.alibhai.mdxserve",
		appleTeamId: "2C843H3ZG6",
		// iPhone and iPad: an iPad runs the app at its own size, not in iPhone compatibility mode.
		supportsTablet: true,
		// Expo Go has its own Info.plist, so these apply only to a development or TestFlight build.
		infoPlist: {
			// Plain HTTP to a server on the local network (`http://192.168.1.10:4040`,
			// `http://mdxserve-7f0c2c1e.local:4040`): App Transport Security allows local IP
			// addresses, unqualified names and `.local` with NSAllowsLocalNetworking. A tailnet is
			// neither: `*.ts.net` is a public DNS name and 100.64.0.0/10 is not a local range, so
			// plain HTTP to a tailnet name or address needs its own exceptions (iOS 17 and later take
			// an IP range). Tailnet traffic is already encrypted by WireGuard. HTTPS needs nothing.
			NSAppTransportSecurity: {
				NSAllowsLocalNetworking: true,
				NSExceptionDomains: {
					"ts.net": { NSIncludesSubdomains: true, NSExceptionAllowsInsecureHTTPLoads: true },
					"100.64.0.0/10": { NSExceptionAllowsInsecureHTTPLoads: true },
					"fd7a:115c:a1e0::/48": { NSExceptionAllowsInsecureHTTPLoads: true },
				},
			},
			// Add a server lists the servers on this Wi-Fi (modules/bonjour-browser). iOS asks the
			// reader the first time, with this text, and browses only the service types listed here.
			// The same permission lets a development build reach Metro on the LAN.
			NSLocalNetworkUsageDescription: "mdxserve looks for mdxserve servers on your Wi-Fi network.",
			NSBonjourServices: ["_mdxserve._tcp"],
			// The app's only encryption is the system's HTTPS, which is exempt from export
			// compliance: without this, App Store Connect asks before every build can be tested.
			ITSAppUsesNonExemptEncryption: false,
		},
	},
	android: {
		package: "co.alibhai.mdxserve",
		adaptiveIcon: {
			foregroundImage: "./assets/mark.png",
			backgroundColor: tileColor,
		},
		// Permissions the app does not use, which the prebuild template (storage, overlay, vibration)
		// or a package (expo-secure-store's biometric prompt, which the app never asks for) adds. What
		// is left: the internet and the network state (expo-network), the camera for the pairing code
		// (expo-camera, asked when the scanner opens), and androidx's own receiver permission. A
		// debug build also has React Native's overlay and local network permissions, for Metro.
		// Local network access (Add a server's list, modules/bonjour-browser, and plain HTTP to a LAN
		// address): Android 17 asks for it as `ACCESS_LOCAL_NETWORK` ("Nearby devices") only of an
		// app that targets Android 17; this one targets an earlier version (Expo SDK 58's default),
		// which has it without declaring or asking. A reader can still turn it off in Settings, and
		// Add a server then says so. Declare and ask for it, on opening Add a server, once the app
		// targets Android 17.
		blockedPermissions: [
			"android.permission.READ_EXTERNAL_STORAGE",
			"android.permission.WRITE_EXTERNAL_STORAGE",
			"android.permission.SYSTEM_ALERT_WINDOW",
			"android.permission.VIBRATE",
			"android.permission.USE_BIOMETRIC",
			"android.permission.USE_FINGERPRINT",
		],
	},
	plugins: [
		"expo-router",
		// Expo applies expo-dev-client on its own; it is named here so that a release build leaves
		// out the `exp+mdxserve` URL scheme, which only opens a development build from Metro.
		// The `_expo._tcp` Bonjour type it adds is stripped from a Release-configuration build by
		// expo-dev-launcher's own build phase.
		["expo-dev-client", { addGeneratedScheme: !release }],
		// The camera prompt's text, for scanning the code `mdxserve pair` prints. Expo Go shows its
		// own; a development or TestFlight build shows this. The scanner records no sound.
		[
			"expo-camera",
			{
				cameraPermission: "mdxserve uses the camera to scan the pairing code a server prints.",
				microphonePermission: false,
				recordAudioAndroid: false,
			},
		],
		[
			"expo-splash-screen",
			// The launch screen: the lockup (`yarn mobile icon`) centred on the page colour, in the
			// system's light or dark appearance. src/opening/ draws the same over it and animates it away.
			{
				image: "./assets/opening-light.png",
				imageWidth: lockup.box,
				backgroundColor: lockup.themes.light.page,
				dark: { image: "./assets/opening-dark.png", backgroundColor: lockup.themes.dark.page },
				// Android 12 and later show the launch image in a circle, which crops the wordmark:
				// there it is the tile alone, where the lockup has it, and the opening (src/opening/)
				// starts without the wordmark. iOS keeps the whole lockup.
				android: {
					image: "./assets/opening-mark.png",
					dark: { image: "./assets/opening-mark.png" },
				},
			},
		],
	],
	extra: {
		// The EAS project `eas init` created; EAS Build and Submit look it up by this id.
		eas: { projectId: "879076f5-0ba8-45f4-81d0-b1a39cb511f3" },
		commit: sourceCommit(),
	},
};

/**
 * Android only (it edits the Android manifest; iOS reads `ios.infoPlist` above): plain HTTP to a
 * server on the local network or a tailnet, as iOS allows it. Android blocks plain HTTP by
 * default, and its network security config names hosts but not address ranges, so the local
 * addresses a server is paired by (192.168.x.x, 10.x.x.x, 100.64.0.0/10) cannot be listed: the
 * narrowest setting that lets a reader pair by such an address is `usesCleartextTraffic`, which
 * allows plain HTTP to any host. That is wider than iOS, which allows it to local and tailnet
 * hosts only; the app still warns before plain HTTP to another machine
 * (src/servers/plain-http.ts). A debug build already allows it, for Metro; Expo Go has its own
 * manifest.
 */
function withPlainHttpOnAndroid(appConfig: ExpoConfig): ExpoConfig {
	return withAndroidManifest(appConfig, (manifestConfig) => {
		const application = AndroidConfig.Manifest.getMainApplicationOrThrow(manifestConfig.modResults);
		application.$["android:usesCleartextTraffic"] = "true";
		return manifestConfig;
	});
}

export default withPlainHttpOnAndroid(config);
