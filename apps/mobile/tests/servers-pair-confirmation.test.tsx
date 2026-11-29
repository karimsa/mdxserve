import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, fireEvent, renderRouter, screen, within } from "expo-router/testing-library";
import { StyleSheet } from "react-native";
import type { EdgeInsets } from "react-native-safe-area-context";
import { Uniwind } from "uniwind";
import { buildAddressUrl, buildAppPairUrl, buildPairUrl } from "@mdxserve/shared/pairing";
import type { ServerInfo } from "@mdxserve/shared/server-info";
import { redirectSystemPath } from "../app/+native-intent";
import { APP_ROUTES } from "./app-routes";
import { loadCompiledStylesheet, resolveTheme, unusable } from "./stylesheet/analyze.js";
import { classesInAppSource } from "./stylesheet/source-classes.js";
import type { ProbeResult } from "../src/servers/connection";
import { consequence } from "../src/servers/ConfirmServer";
import { SERVERS_KEY } from "../src/servers/store";

jest.mock("expo-constants", () => ({
	__esModule: true,
	default: { expoConfig: jest.requireActual<{ default: unknown }>("../app.config").default },
}));

const ID = "5b0c7a4e-2f1d-4c8b-9a3e-6d2f1b0c7a4e";
const TAILNET = "https://box.tail1.ts.net:4040";
const LAN = "http://192.168.1.10:4040";
const CODE = "Abcdefghijklmnopqrstuv";
const TOKEN = (name: string) => `${name}.${"x".repeat(120)}.sig`;

function info(overrides: Partial<ServerInfo> = {}): ServerInfo {
	return {
		id: ID,
		name: "box",
		version: "0.7.0",
		permissions: "full",
		mermaidVersion: "10.9.8",
		treeSchemaVersion: 1,
		tailnetUrls: [],
		auth: "jwt",
		...overrides,
	};
}

const mockAnswers = new Map<string, ProbeResult>();
jest.mock("../src/servers/probe", () => ({
	createProbe: () => async (origin: string) =>
		mockAnswers.get(origin) ?? { kind: "failed", cause: "could not connect" },
}));

const mockRedeem: { answer: () => Promise<unknown> } = { answer: async () => ({}) };
jest.mock("@mdxserve/client/api", () => ({
	createApiClient: () => ({
		redeemPairing: { mutate: () => mockRedeem.answer() },
		endSession: { mutate: async () => ({ ended: true }) },
	}),
}));

const mockCamera: { onScan: ((result: { data: string }) => void) | undefined } = {
	onScan: undefined,
};
jest.mock("expo-camera", () => {
	const { createElement } = jest.requireActual<typeof import("react")>("react");
	const { View } = jest.requireActual<typeof import("react-native")>("react-native");
	return {
		useCameraPermissions: () => [
			{ granted: true, canAskAgain: true },
			async () => {},
			async () => {},
		],
		CameraView: (props: {
			testID?: string;
			onBarcodeScanned?: (result: { data: string }) => void;
		}) => {
			mockCamera.onScan = props.onBarcodeScanned;
			return createElement(View, { testID: props.testID });
		},
	};
});

function redeemed() {
	return {
		serverId: ID,
		serverName: "box",
		authTokenExpiresIn: 3600,
		refreshTokenExpiresIn: 30 * 86_400,
		tokens: { authToken: TOKEN("auth"), refreshToken: TOKEN("refresh") },
	};
}

async function scan(data: string) {
	await renderRouter(APP_ROUTES, { initialUrl: "/servers/scan" });
	await screen.findByTestId("qr-camera");
	await act(async () => mockCamera.onScan?.({ data }));
	return within(await screen.findByTestId("confirm-server"));
}

/** The page's text and controls, top to bottom, as VoiceOver reads them. */
function order(page: ReturnType<typeof within>): string[] {
	return page
		.getAllByText(/./)
		.map((node) => String(node.props.children))
		.filter((text) => text.length > 0);
}

interface HostElement {
	type: string;
	props: Record<string, any>;
	children: (HostElement | string)[] | null;
}

function allHosts(tree: unknown, type: string): HostElement[] {
	if (tree === null || typeof tree !== "object") return [];
	if (Array.isArray(tree)) return tree.flatMap((child) => allHosts(child, type));
	const element = tree as HostElement;
	return [...(element.type === type ? [element] : []), ...allHosts(element.children ?? [], type)];
}

function withTestId(tree: unknown, testID: string): HostElement | undefined {
	if (tree === null || typeof tree !== "object") return undefined;
	if (Array.isArray(tree)) {
		for (const child of tree) {
			const found = withTestId(child, testID);
			if (found) return found;
		}
		return undefined;
	}
	const element = tree as HostElement;
	if (element.props?.testID === testID) return element;
	return withTestId(element.children ?? [], testID);
}

/** What UIKit reports as the page's own safe area: what overlaps it, header and bottom included. */
async function setPageInsets(insets: EdgeInsets) {
	const provider = allHosts(screen.toJSON(), "RNCSafeAreaProvider")
		.filter((candidate) => withTestId(candidate.children, "confirm-server") !== undefined)
		.at(-1);
	if (!provider) throw new Error("no safe area provider around the page");
	await act(async () => {
		provider.props.onInsetsChange({
			nativeEvent: { insets, frame: { x: 0, y: 0, width: 393, height: 852 } },
		});
	});
}

beforeEach(async () => {
	mockAnswers.clear();
	mockCamera.onScan = undefined;
	mockRedeem.answer = async () => redeemed();
	(globalThis as { mdxserveSecureStore?: Map<string, string> }).mdxserveSecureStore?.clear();
	await AsyncStorage.clear();
});

afterEach(async () => {
	await act(() => Uniwind.setTheme("light"));
});

describe("the confirmation page's classes", () => {
	it.each(["light", "dark"])(
		"are all in the compiled stylesheet with usable values (%s)",
		(theme) => {
			const { classes } = resolveTheme(loadCompiledStylesheet(), theme);
			const names = [
				...classesInAppSource("src/servers/ConfirmServer.tsx"),
				...classesInAppSource("src/controls.tsx", ["SIZE_BOX", "TONE_BOX", "TONE_WORDS"]),
			];
			expect(names).toEqual(expect.arrayContaining(["bg-surface-accent", "rounded-full"]));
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

describe("what saying yes gives the phone", () => {
	it("is true for the server's permissions and for pairing or adding", () => {
		expect(consequence("pair", "full")).toBe(
			"This phone will be able to read, edit and comment on the documents this server shares, and move them to the Trash, until you unpair it.",
		);
		expect(consequence("pair", "restricted")).toBe(
			"This phone will be able to read the documents this server shares, until you unpair it.",
		);
		expect(consequence("add", "full")).toBe(
			"It needs no pairing: this phone, and anyone else who can reach it, can read and change its documents.",
		);
		expect(consequence("add", "restricted")).toBe(
			"It needs no pairing: this phone, and anyone else who can reach it, can read its documents.",
		);
	});
});

describe.each(["light", "dark"] as const)("the confirmation page (%s)", (theme) => {
	beforeEach(async () => {
		await act(() => Uniwind.setTheme(theme));
	});

	it("reads heading, address, sentence, Pair and Cancel, top to bottom, with the heading a header and no warning over HTTPS", async () => {
		mockAnswers.set(TAILNET, { kind: "ok", info: info() });
		const page = await scan(buildPairUrl(TAILNET, CODE));
		expect(order(page)).toEqual([
			"Pair with box?",
			"box.tail1.ts.net:4040",
			consequence("pair", "full"),
			"Pair",
			"Cancel",
		]);
		expect(page.getByRole("heading", { name: "Pair with box?" })).toBeOnTheScreen();
		expect(page.queryByText("Not encrypted")).toBeNull();
		const pair = page.getByRole("button", { name: "Pair with box" });
		expect(StyleSheet.flatten(pair.props.style)).toMatchObject({ minHeight: 50 });
		const cancel = page.getByRole("button", { name: "Cancel" });
		expect(StyleSheet.flatten(cancel.props.style)).toMatchObject({ minHeight: 44 });
	});

	it("warns under the address for plain HTTP", async () => {
		mockAnswers.set(LAN, { kind: "ok", info: info({ permissions: "restricted" }) });
		const page = await scan(buildPairUrl(LAN, CODE));
		expect(order(page)).toEqual([
			"Pair with box?",
			"192.168.1.10:4040",
			"Not encrypted",
			consequence("pair", "restricted"),
			"Pair",
			"Cancel",
		]);
	});

	it("pairs on Pair, busy meanwhile with Cancel disabled, then says it paired with Done", async () => {
		mockAnswers.set(TAILNET, { kind: "ok", info: info() });
		let answer: (value: unknown) => void = () => {};
		mockRedeem.answer = () => new Promise((resolve) => (answer = resolve));
		const page = await scan(buildPairUrl(TAILNET, CODE));
		await fireEvent.press(page.getByRole("button", { name: "Pair with box" }));
		const busy = within(screen.getByTestId("confirm-server"));
		expect(busy.getByText("Pairing…")).toBeOnTheScreen();
		expect(busy.getByRole("button", { name: "Pairing…" }).props.accessibilityState).toMatchObject({
			busy: true,
		});
		expect(busy.getByRole("button", { name: "Cancel" }).props.accessibilityState).toMatchObject({
			disabled: true,
		});
		await act(async () => answer(redeemed()));
		const done = within(screen.getByTestId("confirm-server"));
		expect(done.getByText("Paired with box")).toBeOnTheScreen();
		expect(done.queryByRole("button", { name: "Cancel" })).toBeNull();
		await fireEvent.press(done.getByRole("button", { name: "Done" }));
		expect(screen).toHavePathname("/servers");
	});

	it("shows a failure in the sentence's place, with Try again when it may help", async () => {
		mockAnswers.set(TAILNET, { kind: "ok", info: info() });
		mockRedeem.answer = async () => {
			throw new TypeError("Network request failed");
		};
		const page = await scan(buildPairUrl(TAILNET, CODE));
		await fireEvent.press(page.getByRole("button", { name: "Pair with box" }));
		const failed = within(await screen.findByTestId("confirm-server"));
		expect(
			await failed.findByText(/No answer from box.tail1.ts.net:4040 while pairing/),
		).toBeOnTheScreen();
		// The failure and Try again take the sentence's place; Pair's place is kept, empty.
		expect(order(failed)).toEqual([
			"Pair with box?",
			"box.tail1.ts.net:4040",
			expect.stringMatching(/^No answer from box.tail1.ts.net:4040 while pairing/),
			"Try again",
			"Cancel",
		]);
		expect(failed.queryByRole("button", { name: "Pair with box" })).toBeNull();
		const tryAgain = failed.getByRole("button", { name: "Try again" });
		expect(StyleSheet.flatten(tryAgain.props.style)).toMatchObject({ minHeight: 44 });
		mockRedeem.answer = async () => redeemed();
		await fireEvent.press(failed.getByRole("button", { name: "Try again" }));
		expect(await screen.findByText("Paired with box")).toBeOnTheScreen();
	});

	it("offers no Try again when asking again cannot help", async () => {
		mockAnswers.set(TAILNET, { kind: "ok", info: info() });
		mockRedeem.answer = async () => {
			throw Object.assign(new Error("This pairing code was already used"), {
				data: { code: "CONFLICT" },
			});
		};
		const page = await scan(buildPairUrl(TAILNET, CODE));
		await fireEvent.press(page.getByRole("button", { name: "Pair with box" }));
		const failed = within(await screen.findByTestId("confirm-server"));
		expect(await failed.findByRole("alert")).toBeOnTheScreen();
		expect(failed.queryByRole("button", { name: "Try again" })).toBeNull();
		expect(failed.getByRole("button", { name: "Cancel" })).toBeOnTheScreen();
		expect(await AsyncStorage.getItem(SERVERS_KEY)).toBeNull();
	});

	it("is the same page for an mdxserve://pair link, which leaves the code out of the route", async () => {
		mockAnswers.set(LAN, { kind: "ok", info: info({ permissions: "restricted" }) });
		const initialUrl = redirectSystemPath({ path: buildAppPairUrl(LAN, CODE), initial: true });
		await renderRouter(APP_ROUTES, { initialUrl: initialUrl ?? "/" });
		const page = within(await screen.findByTestId("confirm-server"));
		expect(order(page)).toEqual([
			"Pair with box?",
			"192.168.1.10:4040",
			"Not encrypted",
			consequence("pair", "restricted"),
			"Pair",
			"Cancel",
		]);
		expect(screen).toHaveSearchParams({});
		expect(screen.queryByText(CODE, { exact: false })).toBeNull();
		await fireEvent.press(page.getByRole("button", { name: "Cancel" }));
		expect(screen).toHavePathname("/");
		expect(await AsyncStorage.getItem(SERVERS_KEY)).toBeNull();
	});

	it.each([
		// A regular iPhone: the bar above, the tab bar and home indicator below.
		["an iPhone with the tab bar at the bottom", { top: 103, right: 0, bottom: 83, left: 0 }],
		// A folded Duo: the bar above, the vertical bar at the side, the home indicator below.
		["a folded Duo", { top: 82, right: 84, bottom: 21, left: 0 }],
	] as const)(
		"fits what shows on %s: only the server scrolls, the buttons sit above what covers the bottom",
		async (_, insets) => {
			mockAnswers.set(TAILNET, { kind: "ok", info: info() });
			await scan(buildPairUrl(TAILNET, CODE));
			await setPageInsets(insets);
			const tree = screen.toJSON();
			const page = withTestId(tree, "confirm-server");
			const scroll = withTestId(tree, "confirm-server-scroll");
			if (!page || !scroll) throw new Error("no page");
			// The page is padded by what overlaps it, so the scroll view is exactly what shows.
			expect(StyleSheet.flatten(page.props.style)).toMatchObject({
				paddingTop: insets.top,
				paddingBottom: insets.bottom + 8,
				paddingRight: 16 + insets.right,
			});
			// Nothing is inset again inside it, so content that fits is no taller than the scroll
			// view and cannot scroll; content that does not fit (large text) grows and scrolls.
			expect(scroll.props.contentInsetAdjustmentBehavior).toBe("never");
			const content = StyleSheet.flatten(
				screen.getByTestId("confirm-server-scroll").props.contentContainerStyle,
			);
			expect(content).toMatchObject({ flexGrow: 1, justifyContent: "center" });
			expect(content).not.toHaveProperty("height");
			// Pair and Cancel are pinned below it, outside what scrolls, whatever the text size.
			expect(withTestId(scroll.children, "confirm-server-buttons")).toBeUndefined();
			const buttons = within(screen.getByTestId("confirm-server-buttons"));
			expect(buttons.getByRole("button", { name: "Pair with box" })).toBeOnTheScreen();
			expect(buttons.getByRole("button", { name: "Cancel" })).toBeOnTheScreen();
		},
	);

	it("goes back to the camera on Cancel, pairing nothing", async () => {
		mockAnswers.set(TAILNET, { kind: "ok", info: info() });
		const page = await scan(buildPairUrl(TAILNET, CODE));
		await fireEvent.press(page.getByRole("button", { name: "Cancel" }));
		expect(await screen.findByTestId("qr-camera")).toBeOnTheScreen();
		expect(await AsyncStorage.getItem(SERVERS_KEY)).toBeNull();
	});

	it("asks to Add a server that needs no pairing, in the same layout", async () => {
		mockAnswers.set(LAN, { kind: "ok", info: info({ auth: "none" }) });
		const page = await scan(buildAddressUrl({ origin: LAN, serverId: ID }));
		expect(order(page)).toEqual([
			"Add box?",
			"192.168.1.10:4040",
			"Not encrypted",
			consequence("add", "full"),
			"Add",
			"Cancel",
		]);
		await fireEvent.press(page.getByRole("button", { name: "Add box" }));
		expect(screen).toHavePathname("/servers");
	});
});
