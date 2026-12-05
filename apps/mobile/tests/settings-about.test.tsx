import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Clipboard from "expo-clipboard";
import { ExecutionEnvironment } from "expo-constants";
import { act, fireEvent, renderRouter, screen, waitFor, within } from "expo-router/testing-library";
import { StyleSheet } from "react-native";
import { Uniwind } from "uniwind";
import { aboutSections, formatAboutText } from "../src/app-info";
import { SERVERS_KEY } from "../src/servers/store";
import { APP_ROUTES } from "./app-routes";
import cli from "../../../packages/server/package.json";
import { loadCompiledStylesheet, resolveTheme, unusable } from "./stylesheet/analyze.js";
import { classesInAppSource } from "./stylesheet/source-classes.js";

// Expo Go's constants: the config `expo start` serves (with the commit app.config.ts read), the
// host, and Expo Go's own version. Expo Go has no build number of the app's.
jest.mock("expo-constants", () => {
	const actual = jest.requireActual<typeof import("expo-constants")>("expo-constants");
	const config = jest.requireActual<{ default: { extra: object } }>("../app.config").default;
	return {
		__esModule: true,
		ExecutionEnvironment: actual.ExecutionEnvironment,
		default: {
			expoConfig: {
				...config,
				sdkVersion: "58.0.0",
				extra: { ...config.extra, commit: "0123abcd4567" },
			},
			executionEnvironment: "storeClient",
			expoVersion: "58.0.5",
			platform: { ios: { buildNumber: null } },
		},
	};
});

jest.mock("expo-clipboard", () => ({ setStringAsync: jest.fn(async () => true) }));

const SERVER_NAME = "karims-mac-studio";
const SERVER_ADDRESS = "https://karims-mac-studio.tail1.ts.net:4040";

beforeEach(async () => {
	await AsyncStorage.clear();
	// A server the reader added: nothing about it may reach the About page.
	await AsyncStorage.setItem(
		SERVERS_KEY,
		JSON.stringify({
			servers: [
				{
					id: "5b0c7a4e-2f1d-4c8b-9a3e-6d2f1b0c7a4e",
					name: SERVER_NAME,
					label: "Studio",
					version: "0.7.0",
					permissions: "full",
					treeSchemaVersion: 1,
					addedAt: "2026-11-27T12:00:00.000Z",
					addresses: [{ url: SERVER_ADDRESS, source: "manual" }],
				},
			],
		}),
	);
	jest.mocked(Clipboard.setStringAsync).mockClear();
});

afterEach(async () => {
	await act(async () => Uniwind.setTheme("light"));
});

const sheet = loadCompiledStylesheet();

function everyStyle(tree: unknown): Record<string, unknown>[] {
	if (!tree || typeof tree !== "object") return [];
	if (Array.isArray(tree)) return tree.flatMap(everyStyle);
	const node = tree as { props?: { style?: unknown }; children?: unknown };
	const own = node.props?.style ? [StyleSheet.flatten(node.props.style as never) ?? {}] : [];
	return [...own, ...everyStyle(node.children)];
}

/** Style values the stylesheet left unresolved (a `var()` or `calc()` the app cannot draw). */
function unresolved(tree: unknown): string[] {
	return everyStyle(tree).flatMap((style) =>
		Object.entries(style).flatMap(([property, value]) =>
			value === undefined || (typeof value === "string" && /var\(|calc\(/.test(value))
				? [`${property}: ${String(value)}`]
				: [],
		),
	);
}

describe("the Settings and About screens' classes", () => {
	it.each(["light", "dark"])(
		"are all in the compiled stylesheet with usable values (%s)",
		(theme) => {
			const { classes } = resolveTheme(sheet, theme);
			const names = [
				...classesInAppSource("app/(tabs)/settings/index.tsx"),
				...classesInAppSource("app/(tabs)/settings/about.tsx"),
			];
			expect(names.length).toBeGreaterThan(5);
			expect(names.filter((name) => !(name in classes))).toEqual([]);
			const problems = names.flatMap((name) =>
				Object.entries(classes[name]).flatMap(([property, value]) => {
					const why = unusable(value);
					return why ? [`${name} ${property}: ${why}`] : [];
				}),
			);
			expect(problems).toEqual([]);
		},
	);
});

describe.each(["light", "dark"] as const)("Settings (%s)", (theme) => {
	beforeEach(async () => {
		await act(() => Uniwind.setTheme(theme));
	});

	it("lists only its categories, Tailscale first and About last", async () => {
		await renderRouter(APP_ROUTES, { initialUrl: "/settings" });
		const settings = within(screen.getByTestId("settings-content"));
		expect(settings.getAllByRole("button").map((row) => row.props.accessibilityLabel)).toEqual([
			"Tailscale, Not connected",
			"Tables",
			"About",
		]);
		expect(settings.queryByText(/theme/i)).toBeNull();
		expect(settings.queryByText(/0\.1\.0|React Native/)).toBeNull();
	});

	it("opens About, which shows every detail with a value", async () => {
		await renderRouter(APP_ROUTES, { initialUrl: "/settings" });
		await fireEvent.press(screen.getByRole("button", { name: "About" }));
		expect(screen).toHavePathname("/settings/about");
		const about = within(await screen.findByTestId("about-content"));
		const expectedLabels = [
			"Version",
			"Build",
			"Runs in",
			"JavaScript",
			"Commit",
			"Expo SDK",
			"React Native",
			"System",
			"Model",
			"Model identifier",
			"Window",
			"Layout",
			"Safe area",
			"Appearance",
			"Text size",
			"Locale",
			"Time zone",
			"Liquid Glass",
			"Selectable text",
			"Table menu",
		];
		for (const label of expectedLabels) expect(about.getByText(label)).toBeOnTheScreen();
		// The app carries the CLI's version, without a release candidate's suffix (app.config.ts).
		expect(about.getByText(cli.version.split(/[-+]/)[0])).toBeOnTheScreen();
		expect(about.getByText("Expo Go 58.0.5")).toBeOnTheScreen();
		expect(about.getByText("0123abcd4567")).toBeOnTheScreen();
		expect(about.getByText("58.0.0")).toBeOnTheScreen();
		// The system's scheme, which the app follows: jest's is light whatever theme Uniwind draws.
		expect(about.getByText("Light")).toBeOnTheScreen();
		// Expo Go has no build of the app, and no selectable text module.
		expect(about.getAllByText("Unavailable").length).toBeGreaterThan(0);
		expect(about.getAllByText("Not in this build")).toHaveLength(2);
		const content = screen.getByTestId("about-content");
		expect(everyStyle(content).length).toBeGreaterThan(20);
		expect(unresolved(content)).toEqual([]);
	});

	it("copies what it shows, and nothing private", async () => {
		await renderRouter(APP_ROUTES, { initialUrl: "/settings/about" });
		const about = within(await screen.findByTestId("about-content"));
		await fireEvent.press(about.getByRole("button", { name: "Copy details" }));
		await waitFor(() => expect(Clipboard.setStringAsync).toHaveBeenCalledTimes(1));
		expect(await about.findByRole("button", { name: "Copied" })).toBeOnTheScreen();

		const copied = jest.mocked(Clipboard.setStringAsync).mock.calls[0][0];
		// Every line of the copy is a section title or a label and value the page shows.
		for (const line of copied.split("\n").filter((text) => text !== "")) {
			const separator = line.indexOf(": ");
			if (separator === -1) {
				expect(about.getByRole("header", { name: line })).toBeOnTheScreen();
				continue;
			}
			expect(about.getByText(line.slice(0, separator))).toBeOnTheScreen();
			expect(about.getAllByText(line.slice(separator + 2)).length).toBeGreaterThan(0);
		}
		expect(copied.split("\n").filter((line) => line.includes(": "))).toHaveLength(20);

		for (const secret of [SERVER_NAME, SERVER_ADDRESS, "Studio", "tail1"]) {
			expect(copied).not.toContain(secret);
			expect(about.queryByText(new RegExp(secret))).toBeNull();
		}
	});
});

const KNOWN = {
	version: "0.1.0",
	buildNumber: "42",
	executionEnvironment: ExecutionEnvironment.Bare,
	expoGoVersion: null,
	developmentBundle: true,
	commit: "0123abcd4567",
	sdkVersion: "58.0.0",
	reactNativeVersion: "0.88.1",
	systemName: "iOS",
	systemVersion: "27.1",
	modelName: "iPhone Duo",
	modelId: "iPhone19,1",
	isDevice: true,
	window: { width: 466, height: 912, fontScale: 1.176 },
	insets: { top: 0, right: 84, bottom: 20, left: 0 },
	colorScheme: "dark",
	locale: "en-CA",
	timeZone: "America/Toronto",
	liquidGlass: true,
	selectableText: { native: 2, script: 2 },
	tableMenu: 2 as const,
};

describe("aboutSections", () => {
	it("describes a development build on a folded iPhone Duo", () => {
		expect(formatAboutText(aboutSections(KNOWN))).toBe(
			[
				"App",
				"Version: 0.1.0",
				"Build: 42",
				"Runs in: Development build",
				"JavaScript: Development bundle",
				"Commit: 0123abcd4567",
				"Expo SDK: 58.0.0",
				"React Native: 0.88.1",
				"",
				"Device",
				"System: iOS 27.1",
				"Model: iPhone Duo",
				"Model identifier: iPhone19,1",
				"Window: 466 × 912 pt",
				"Layout: Narrow (folded or phone)",
				"Safe area: top 0, right 84, bottom 20, left 0",
				"Appearance: Dark",
				"Text size: 118%",
				"Locale: en-CA",
				"Time zone: America/Toronto",
				"",
				"Native features",
				"Liquid Glass: Available",
				"Selectable text: Module runs format 2, app writes 2",
				"Table menu: ContextMenu module, menu format 2",
			].join("\n"),
		);
	});

	it("names a release build, a wide window and a simulator", () => {
		const fields = aboutSections({
			...KNOWN,
			developmentBundle: false,
			isDevice: false,
			window: { width: 932, height: 912, fontScale: 1 },
		}).flatMap((section) => section.fields);
		const valueOf = (label: string) => fields.find((field) => field.label === label)?.value;
		expect(valueOf("Runs in")).toBe("Release build");
		expect(valueOf("JavaScript")).toBe("Production bundle");
		expect(valueOf("Layout")).toBe("Wide (unfolded)");
		expect(valueOf("Model")).toBe("Simulator (iPhone Duo)");
	});

	it("calls an Android emulator an emulator", () => {
		const fields = aboutSections({
			...KNOWN,
			systemName: "android",
			modelName: "sdk_gphone64_arm64",
			isDevice: false,
		}).flatMap((section) => section.fields);
		expect(fields.find((field) => field.label === "Model")?.value).toBe(
			"Emulator (sdk_gphone64_arm64)",
		);
	});

	it("says Unavailable for whatever the app cannot read, never a guess", () => {
		const fields = aboutSections({
			...KNOWN,
			version: undefined,
			buildNumber: null,
			executionEnvironment: undefined,
			commit: undefined,
			sdkVersion: undefined,
			systemVersion: undefined,
			modelName: null,
			modelId: undefined,
			isDevice: undefined,
			colorScheme: null,
			locale: undefined,
			timeZone: undefined,
		}).flatMap((section) => section.fields);
		const unavailable = fields
			.filter((field) => field.value === "Unavailable")
			.map((field) => field.label);
		expect(unavailable).toEqual([
			"Version",
			"Build",
			"Runs in",
			"Commit",
			"Expo SDK",
			"System",
			"Model",
			"Model identifier",
			"Appearance",
			"Locale",
			"Time zone",
		]);
	});
});
