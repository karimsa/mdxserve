import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, fireEvent, renderRouter, screen } from "expo-router/testing-library";
import { router } from "expo-router";
import { AccessibilityInfo, AppState } from "react-native";
import { Uniwind } from "uniwind";
import type { ServerInfo } from "@mdxserve/shared/server-info";
import { APP_ROUTES } from "./app-routes";
import type { ProbeResult } from "../src/servers/connection";
import { SERVERS_KEY } from "../src/servers/store";

jest.mock("expo-constants", () => ({
	__esModule: true,
	default: { expoConfig: jest.requireActual<{ default: unknown }>("../app.config").default },
}));

jest.mock("expo-camera", () => {
	const { createElement } = jest.requireActual<typeof import("react")>("react");
	const { View } = jest.requireActual<typeof import("react-native")>("react-native");
	return {
		useCameraPermissions: () => [
			{ granted: true, canAskAgain: true },
			async () => {},
			async () => {},
		],
		CameraView: (props: { testID?: string }) => createElement(View, { testID: props.testID }),
	};
});

const ID = "5b0c7a4e-2f1d-4c8b-9a3e-6d2f1b0c7a4e";
const LAN = "http://mdxserve-5b0c7a4e.local:4040";

/** What each origin answers to getServerInfo; anything else does not answer. */
const mockAnswers = new Map<string, ProbeResult>();
jest.mock("../src/servers/probe", () => ({
	createProbe: () => async (origin: string) =>
		mockAnswers.get(origin) ?? { kind: "failed", cause: "could not connect" },
}));

jest.mock("@mdxserve/client/api", () => ({
	createApiClient: () => ({ listRoots: { query: async () => ({ roots: [] }) } }),
}));

/** The Bonjour browser: what was asked of it, and a way to send it events. A new one each test. */
const mockBrowser = {
	calls: [] as string[],
	listeners: new Map<string, (event: unknown) => void>(),
	native: undefined as unknown,
};
function newBrowser() {
	mockBrowser.calls = [];
	mockBrowser.listeners = new Map();
	mockBrowser.native = {
		start: (type: string) => mockBrowser.calls.push(`start ${type}`),
		stop: () => mockBrowser.calls.push("stop"),
		addListener: (name: string, listener: (event: unknown) => void) => {
			mockBrowser.listeners.set(name, listener);
			return { remove: () => mockBrowser.listeners.delete(name) };
		},
	};
}
jest.mock("../modules/bonjour-browser", () => ({
	get BonjourBrowser() {
		return mockBrowser.native;
	},
}));

function info(): ServerInfo {
	return {
		id: ID,
		name: "box",
		version: "0.7.0",
		permissions: "full",
		mermaidVersion: "10.9.8",
		treeSchemaVersion: 1,
		tailnetUrls: [],
	};
}

const ADVERT = JSON.stringify([{ name: "box", txt: { v: "1", id: ID, lan: LAN } }]);

async function emit(name: string, event: unknown) {
	await act(async () => mockBrowser.listeners.get(name)?.(event));
}

/** Let the checks of found servers answer. */
async function settle() {
	// renderRouter runs the timers by hand.
	for (let round = 0; round < 5; round += 1) {
		await act(async () => {
			jest.advanceTimersByTime(50);
		});
	}
}

beforeEach(async () => {
	mockAnswers.clear();
	newBrowser();
	await AsyncStorage.clear();
});

afterEach(async () => {
	await act(() => Uniwind.setTheme("light"));
});

describe.each(["light", "dark"] as const)(
	"the empty home screen looking for servers (%s)",
	(theme) => {
		beforeEach(async () => {
			await act(() => Uniwind.setTheme(theme));
		});

		it("keeps the steps while nothing is found", async () => {
			await renderRouter(APP_ROUTES);
			await screen.findByTestId("first-open");
			expect(mockBrowser.calls).toEqual(["start _mdxserve._tcp"]);
			await emit("onServices", { services: "[]" });
			await settle();
			expect(screen).toHavePathname("/");
			expect(screen.getByTestId("first-open")).toBeOnTheScreen();
		});

		it("opens Add a server, with the server already listed, once a found server answers", async () => {
			const announce = jest.spyOn(AccessibilityInfo, "announceForAccessibility");
			mockAnswers.set(LAN, { kind: "ok", info: info() });
			await renderRouter(APP_ROUTES);
			await screen.findByTestId("first-open");
			await emit("onServices", { services: ADVERT });
			await settle();
			expect(screen).toHavePathname("/add");
			expect(screen.getByTestId("add-server-content")).toBeOnTheScreen();
			expect(screen.getByText("box")).toBeOnTheScreen();
			expect(announce).toHaveBeenCalledWith("Found a server. Choose it to add it.");
			// One browse for both screens: Add a server did not start a second one.
			expect(mockBrowser.calls.filter((call) => call.startsWith("start"))).toHaveLength(1);
			announce.mockRestore();
		});

		it("stays on the steps for an advert that never answers", async () => {
			await renderRouter(APP_ROUTES);
			await screen.findByTestId("first-open");
			await emit("onServices", { services: ADVERT });
			await settle();
			expect(screen).toHavePathname("/");
		});

		it("goes back to the steps, and stays there while the same server is still found", async () => {
			mockAnswers.set(LAN, { kind: "ok", info: info() });
			await renderRouter(APP_ROUTES);
			await screen.findByTestId("first-open");
			await emit("onServices", { services: ADVERT });
			await settle();
			expect(screen).toHavePathname("/add");
			await act(async () => router.back());
			await emit("onServices", { services: ADVERT });
			await settle();
			expect(screen).toHavePathname("/");
			expect(screen.getByTestId("first-open")).toBeOnTheScreen();
		});

		it("lets a tap win over a server found after it", async () => {
			mockAnswers.set(LAN, { kind: "ok", info: info() });
			await renderRouter(APP_ROUTES);
			await fireEvent.press(await screen.findByRole("button", { name: "Scan the pairing code" }));
			expect(screen).toHavePathname("/scan");
			// Leaving the home screen stops its browse, a second later.
			await act(async () => {
				jest.advanceTimersByTime(1000);
			});
			expect(mockBrowser.calls).toEqual(["start _mdxserve._tcp", "stop"]);
			await act(async () => router.back());
			await emit("onServices", { services: ADVERT });
			await settle();
			expect(screen).toHavePathname("/");
		});

		it("stays on the steps, with no message, when local network access is refused", async () => {
			await renderRouter(APP_ROUTES);
			await screen.findByTestId("first-open");
			await emit("onState", { state: "denied", message: "", code: -65570 });
			await settle();
			expect(screen).toHavePathname("/");
			expect(screen.queryByText(/not allowed/)).toBeNull();
			expect(screen.getByRole("button", { name: "Scan the pairing code" })).toBeOnTheScreen();
			expect(mockBrowser.calls).toEqual(["start _mdxserve._tcp"]);
		});

		it("does not jump for a server confirmed before the network dropped, kept on screen", async () => {
			mockAnswers.set(LAN, { kind: "ok", info: info() });
			// Add a server confirms it first (its check is cached), then the network drops.
			await renderRouter(APP_ROUTES, { initialUrl: "/servers/add" });
			await emit("onServices", { services: ADVERT });
			await settle();
			expect(screen.getByText("box")).toBeOnTheScreen();
			mockAnswers.clear();
			await act(async () => router.navigate("/"));
			await emit("onServices", { services: ADVERT });
			await settle();
			expect(screen).toHavePathname("/");
			expect(screen.getByTestId("first-open")).toBeOnTheScreen();
		});

		it("does not jump for a server kept on screen through the background that no longer answers", async () => {
			const appStates: Array<(status: string) => void> = [];
			// AppState is a mock already: wrap its implementation and put it back after.
			const listen = jest.mocked(AppState.addEventListener);
			const original = listen.getMockImplementation();
			listen.mockImplementation((event, listener) => {
				appStates.push(listener as (status: string) => void);
				return original?.(event, listener) ?? ({ remove: () => {} } as never);
			});
			// Add a server confirms it first (its check is cached), then the app goes away.
			mockAnswers.set(LAN, { kind: "ok", info: info() });
			await renderRouter(APP_ROUTES, { initialUrl: "/servers/add" });
			await emit("onServices", { services: ADVERT });
			await settle();
			expect(screen.getByText("box")).toBeOnTheScreen();
			mockAnswers.clear();
			await act(async () => router.navigate("/"));
			await act(async () => {
				for (const listener of appStates) listener("background");
			});
			await settle();
			await act(async () => {
				for (const listener of appStates) listener("active");
			});
			await settle();
			expect(screen).toHavePathname("/");
			expect(screen.getByTestId("first-open")).toBeOnTheScreen();
			if (original) listen.mockImplementation(original);
		});

		it("never looks while a server is saved", async () => {
			await AsyncStorage.setItem(
				SERVERS_KEY,
				JSON.stringify({
					servers: [
						{
							id: ID,
							name: "box",
							version: "0.7.0",
							permissions: "full",
							treeSchemaVersion: 1,
							addedAt: "2026-11-27T12:00:00.000Z",
							addresses: [{ url: LAN, source: "manual" }],
						},
					],
				}),
			);
			await renderRouter(APP_ROUTES);
			await screen.findByTestId("library-content");
			await settle();
			expect(mockBrowser.calls).toEqual([]);
		});
	},
);
