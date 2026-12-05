import Constants, { ExecutionEnvironment } from "expo-constants";
import { requireOptionalNativeModule } from "expo";
import type * as Device from "expo-device";
import { isLiquidGlassAvailable } from "expo-glass-effect";
import { Platform, useColorScheme, useWindowDimensions } from "react-native";
import { useSafeAreaInsets, type EdgeInsets } from "react-native-safe-area-context";
import { runsFormats } from "../modules/selectable-text";
import { contextMenuFormat } from "../modules/context-menu";
import { WIDE_WINDOW } from "./vertical-bar";

/** What a value shows when the app cannot read it, rather than a guess. */
const UNAVAILABLE = "Unavailable";

interface AboutField {
	label: string;
	value: string;
}

export interface AboutSection {
	title: string;
	fields: AboutField[];
}

interface ReactNativeVersion {
	major: number;
	minor: number;
	patch: number;
	prerelease?: string | number | null;
}

/**
 * `0.88.1`, or `0.89.0-rc.1` for a prerelease.
 *
 * @internal Exported for its tests.
 */
export function formatReactNativeVersion(version: ReactNativeVersion): string {
	const release = `${version.major}.${version.minor}.${version.patch}`;
	return version.prerelease === undefined || version.prerelease === null
		? release
		: `${release}-${version.prerelease}`;
}

/** Everything the About screen reads, gathered in one place so its wording is testable. */
interface AboutInputs {
	version: string | undefined;
	/** `CFBundleVersion`; null in Expo Go, which has no build of the app. */
	buildNumber: string | null | undefined;
	executionEnvironment: ExecutionEnvironment | undefined;
	/** Expo Go's own version, when the app runs in it. */
	expoGoVersion: string | null | undefined;
	/** Whether the JavaScript bundle is a development bundle (`__DEV__`). */
	developmentBundle: boolean;
	commit: string | undefined;
	sdkVersion: string | undefined;
	reactNativeVersion: string;
	systemName: string | undefined;
	systemVersion: string | undefined;
	modelName: string | null | undefined;
	modelId: string | null | undefined;
	/** False on a simulator or an emulator; undefined where expo-device's native module is absent. */
	isDevice: boolean | undefined;
	window: { width: number; height: number; fontScale: number };
	insets: EdgeInsets;
	colorScheme: string | null | undefined;
	locale: string | undefined;
	timeZone: string | undefined;
	liquidGlass: boolean;
	/**
	 * The `runs` format the SelectableText module reads (null without the module, undefined for a
	 * build from before formats) and the one this JavaScript writes.
	 */
	selectableText: { native: unknown; script: number };
	/** The ContextMenu module's menu format, or null without it. */
	tableMenu: 1 | 2 | null;
}

/** The selectable text module's state, for a bug report: absent, or the formats each side speaks. */
function selectableTextWords({ native, script }: AboutInputs["selectableText"]): string {
	if (native === null) return "Not in this build";
	return `Module runs format ${typeof native === "number" ? native : "unknown"}, app writes ${script}`;
}

function orUnavailable(value: string | null | undefined): string {
	return value === undefined || value === null || value === "" ? UNAVAILABLE : value;
}

/** Expo Go, or the app's own build: a development build runs a development bundle. */
function hostWords(inputs: AboutInputs): string {
	if (inputs.executionEnvironment === ExecutionEnvironment.StoreClient) {
		return inputs.expoGoVersion ? `Expo Go ${inputs.expoGoVersion}` : "Expo Go";
	}
	if (
		inputs.executionEnvironment === ExecutionEnvironment.Bare ||
		inputs.executionEnvironment === ExecutionEnvironment.Standalone
	) {
		return inputs.developmentBundle ? "Development build" : "Release build";
	}
	return UNAVAILABLE;
}

/** A model that is no device: Android's word for it is an emulator, iOS's a simulator. */
function modelWords(inputs: AboutInputs): string {
	const name = orUnavailable(inputs.modelName);
	if (inputs.isDevice !== false) return name;
	return `${inputs.systemName === "android" ? "Emulator" : "Simulator"} (${name})`;
}

function points(value: number): string {
	return String(Math.round(value * 10) / 10);
}

function schemeWords(colorScheme: string | null | undefined): string {
	if (colorScheme === "dark") return "Dark";
	if (colorScheme === "light") return "Light";
	return UNAVAILABLE;
}

/**
 * The About screen's sections, each a list of labels and values. Nothing in them is private:
 * no device name, no server, address or identifier beyond the device's model.
 *
 * @internal Exported for its tests.
 */
export function aboutSections(inputs: AboutInputs): AboutSection[] {
	const { width, height, fontScale } = inputs.window;
	const { top, right, bottom, left } = inputs.insets;
	return [
		{
			title: "App",
			fields: [
				{ label: "Version", value: orUnavailable(inputs.version) },
				{ label: "Build", value: orUnavailable(inputs.buildNumber) },
				{ label: "Runs in", value: hostWords(inputs) },
				{
					label: "JavaScript",
					value: inputs.developmentBundle ? "Development bundle" : "Production bundle",
				},
				{ label: "Commit", value: orUnavailable(inputs.commit) },
				{ label: "Expo SDK", value: orUnavailable(inputs.sdkVersion) },
				{ label: "React Native", value: inputs.reactNativeVersion },
			],
		},
		{
			title: "Device",
			fields: [
				{
					label: "System",
					value:
						inputs.systemName && inputs.systemVersion
							? `${inputs.systemName} ${inputs.systemVersion}`
							: UNAVAILABLE,
				},
				{ label: "Model", value: modelWords(inputs) },
				{ label: "Model identifier", value: orUnavailable(inputs.modelId) },
				{ label: "Window", value: `${points(width)} × ${points(height)} pt` },
				{
					label: "Layout",
					value: width >= WIDE_WINDOW ? "Wide (unfolded)" : "Narrow (folded or phone)",
				},
				{
					label: "Safe area",
					value: `top ${points(top)}, right ${points(right)}, bottom ${points(bottom)}, left ${points(left)}`,
				},
				{ label: "Appearance", value: schemeWords(inputs.colorScheme) },
				{ label: "Text size", value: `${Math.round(fontScale * 100)}%` },
				{ label: "Locale", value: orUnavailable(inputs.locale) },
				{ label: "Time zone", value: orUnavailable(inputs.timeZone) },
			],
		},
		{
			title: "Native features",
			fields: [
				{ label: "Liquid Glass", value: inputs.liquidGlass ? "Available" : "Not available" },
				{ label: "Selectable text", value: selectableTextWords(inputs.selectableText) },
				{
					label: "Table menu",
					value:
						inputs.tableMenu === null
							? "Not in this build"
							: `ContextMenu module, menu format ${inputs.tableMenu}`,
				},
			],
		},
	];
}

/** The same sections as plain text, to paste into a bug report. */
export function formatAboutText(sections: AboutSection[]): string {
	return sections
		.map((section) =>
			[section.title, ...section.fields.map((field) => `${field.label}: ${field.value}`)].join(
				"\n",
			),
		)
		.join("\n\n");
}

/**
 * expo-device's constants, read only where its native module exists: a development build made
 * before the app depended on expo-device has none, and importing the package there throws.
 */
type DeviceConstants = Partial<{
	modelName: typeof Device.modelName;
	modelId: typeof Device.modelId;
	isDevice: typeof Device.isDevice;
}>;

function readDevice(): DeviceConstants {
	return requireOptionalNativeModule<DeviceConstants>("ExpoDevice") ?? {};
}

function readIntl(): { locale: string | undefined; timeZone: string | undefined } {
	try {
		const options = Intl.DateTimeFormat().resolvedOptions();
		return { locale: options.locale, timeZone: options.timeZone };
	} catch {
		return { locale: undefined, timeZone: undefined };
	}
}

/** The commit app.config.ts read when the bundle's config was made (`extra.commit`). */
function readCommit(): string | undefined {
	const commit: unknown = Constants.expoConfig?.extra?.commit;
	return typeof commit === "string" ? commit : undefined;
}

/** The running app's details; they follow the window, the safe area and the theme. */
export function useAboutSections(): AboutSection[] {
	const window = useWindowDimensions();
	const insets = useSafeAreaInsets();
	const colorScheme = useColorScheme();
	const device = readDevice();
	const intl = readIntl();
	return aboutSections({
		version: Constants.expoConfig?.version,
		buildNumber: Constants.platform?.ios?.buildNumber,
		executionEnvironment: Constants.executionEnvironment,
		expoGoVersion: Constants.expoVersion,
		developmentBundle: __DEV__,
		commit: readCommit(),
		sdkVersion: Constants.expoConfig?.sdkVersion,
		reactNativeVersion: formatReactNativeVersion(Platform.constants.reactNativeVersion),
		systemName: Platform.OS === "ios" ? Platform.constants.systemName : Platform.OS,
		systemVersion: Platform.OS === "ios" ? Platform.constants.osVersion : String(Platform.Version),
		modelName: device.modelName,
		modelId: device.modelId,
		isDevice: device.isDevice,
		window: { width: window.width, height: window.height, fontScale: window.fontScale },
		insets,
		colorScheme,
		locale: intl.locale,
		timeZone: intl.timeZone,
		liquidGlass: isLiquidGlassAvailable(),
		selectableText: { native: runsFormats.native, script: runsFormats.script },
		tableMenu: contextMenuFormat,
	});
}
