import { describe, expect, it } from "@jest/globals";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { IOSConfig } from "expo/config-plugins";
import type { ExpoConfig } from "expo/config";
import eas from "../eas.json";

const mobileRoot = path.join(__dirname, "..");
const expoCli = require.resolve("expo/bin/cli", { paths: [mobileRoot] });

type Profile = keyof typeof eas.build;

/** The environment a build of `profile` reads the app config with: eas.json's env, as EAS sets it. */
function profileEnv(profile: Profile): Record<string, string> {
	const { env } = eas.build[profile] as { env?: Record<string, string> };
	return { ...env, EAS_BUILD_PROFILE: profile };
}

/**
 * The app config as prebuild resolves it for one environment, with the Info.plist every config
 * plugin (expo-dev-client's included) writes: `expo config --type introspect`.
 */
function introspect(env: Record<string, string>) {
	const variables = { ...process.env };
	delete variables.EXPO_PUBLIC_APP_VARIANT;
	delete variables.EAS_BUILD_PROFILE;
	Object.assign(variables, env);
	const json = execFileSync(
		process.execPath,
		[expoCli, "config", "--type", "introspect", "--json"],
		{
			cwd: mobileRoot,
			env: variables,
			encoding: "utf8",
			stdio: ["ignore", "pipe", "ignore"],
		},
	);
	const config = JSON.parse(json) as ExpoConfig;
	const plist = (config.ios?.infoPlist ?? {}) as {
		NSBonjourServices?: string[];
		CFBundleURLTypes?: { CFBundleURLSchemes: string[] }[];
	};
	return {
		config,
		bonjour: plist.NSBonjourServices ?? [],
		schemes: (plist.CFBundleURLTypes ?? []).flatMap((type) => type.CFBundleURLSchemes),
	};
}

const RELEASE_PROFILES = (Object.keys(eas.build) as Profile[]).filter(
	(profile) => profile !== "development",
);

describe("the app config per EAS build profile", () => {
	it("has a development profile and at least one release profile", () => {
		expect(Object.keys(eas.build)).toContain("development");
		expect(RELEASE_PROFILES).toEqual(expect.arrayContaining(["preview", "production"]));
	});

	it.each(RELEASE_PROFILES)("builds %s as the release variant", (profile) => {
		expect(profileEnv(profile).EXPO_PUBLIC_APP_VARIANT).toBe("release");
	});

	it("builds the development profile as the development variant", () => {
		expect(profileEnv("development").EXPO_PUBLIC_APP_VARIANT).toBe("development");
	});

	it.each([...RELEASE_PROFILES, "development" as const])(
		"declares an iPhone and iPad app in the %s profile",
		(profile) => {
			const { config } = introspect(profileEnv(profile));
			expect(config.ios?.supportsTablet).toBe(true);
			// TARGETED_DEVICE_FAMILY, which Xcode writes as UIDeviceFamily: 1 is iPhone, 2 iPad.
			expect(IOSConfig.DeviceFamily.getDeviceFamilies(config)).toEqual([1, 2]);
		},
	);

	it("gives the app the published CLI's version without a prerelease suffix, so the two are released together", () => {
		const cli = JSON.parse(
			readFileSync(path.join(mobileRoot, "../../packages/server/package.json"), "utf8"),
		) as { version: string };
		const { config } = introspect(profileEnv("production"));
		// Without a release candidate's suffix: the CLI's `0.9.0-rc.1` builds the app `0.9.0`.
		expect(config.version).toBe(/^\d+\.\d+\.\d+/.exec(cli.version)?.[0]);
		expect(config.version).toMatch(/^\d+\.\d+\.\d+$/);
	});

	it.each(RELEASE_PROFILES)("leaves the development client's URL scheme out of %s", (profile) => {
		const { schemes, bonjour } = introspect(profileEnv(profile));
		expect(schemes).toContain("mdxserve");
		expect(schemes).not.toContain("exp+mdxserve");
		// `_expo._tcp` stays in the config: expo-dev-launcher's build phase deletes it from the
		// Info.plist of a Release-configuration build, which a preview or production build is.
		expect(bonjour).toContain("_mdxserve._tcp");
	});

	it.each([
		["the development profile", profileEnv("development")],
		["Metro and Expo Go, with no profile", {}],
	])("keeps the development client's URL scheme and Bonjour type in %s", (_, env) => {
		const { schemes, bonjour } = introspect(env);
		expect(schemes).toEqual(expect.arrayContaining(["mdxserve", "exp+mdxserve"]));
		expect(bonjour).toEqual(expect.arrayContaining(["_mdxserve._tcp", "_expo._tcp"]));
	});
});
