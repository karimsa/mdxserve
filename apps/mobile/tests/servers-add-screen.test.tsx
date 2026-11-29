import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, fireEvent, renderRouter, screen, waitFor, within } from "expo-router/testing-library";
import { router } from "expo-router";
import { AppState, Dimensions, Linking, StyleSheet } from "react-native";
import { Uniwind } from "uniwind";
import type { ServerInfo } from "@mdxserve/shared/server-info";
import { APP_ROUTES } from "./app-routes";
import { loadCompiledStylesheet, resolveTheme, unusable } from "./stylesheet/analyze.js";
import { classesInAppSource } from "./stylesheet/source-classes.js";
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
const MINI = "0d6f3b1a-8c2e-4f5d-a7b9-1e3c5a7b9d0f";
const LAN = "http://mdxserve-5b0c7a4e.local:4040";
const KEY = "tskey-api-kExAmPlE1CNTRL-0123456789abcdefABCDEF";

function info(
	id: string,
	name: string,
	permissions: ServerInfo["permissions"] = "full",
): ServerInfo {
	return {
		id,
		name,
		version: "0.7.0",
		permissions,
		mermaidVersion: "10.9.8",
		treeSchemaVersion: 1,
		tailnetUrls: [],
	};
}

const mockAnswers = new Map<string, ProbeResult>();
jest.mock("../src/servers/probe", () => ({
	createProbe: () => async (origin: string) =>
		mockAnswers.get(origin) ?? {
			kind: "failed",
			cause: "could not connect (Network request failed)",
		},
}));

type Listener = (event: never) => void;
/** A stand-in for the app's Bonjour browser module; `mockBonjour.present` false is Expo Go. */
const mockBonjour = {
	present: true,
	started: [] as string[],
	stops: 0,
	listeners: new Map<string, Set<Listener>>(),
	emit(name: string, event: unknown) {
		for (const listener of this.listeners.get(name) ?? [])
			(listener as (value: unknown) => void)(event);
	},
};
/**
 * A new module object each test: the app shares one browse per module object between screens
 * and stops it a second after the last one leaves, which must not carry into the next test.
 */
function newNative() {
	return {
		start: (type: string) => mockBonjour.started.push(type),
		stop: () => {
			mockBonjour.stops += 1;
		},
		addListener: (name: string, listener: Listener) => {
			const set = mockBonjour.listeners.get(name) ?? new Set();
			set.add(listener);
			mockBonjour.listeners.set(name, set);
			return { remove: () => set.delete(listener) };
		},
	};
}
let mockNative = newNative();
jest.mock("../modules/bonjour-browser", () => ({
	get BonjourBrowser() {
		return mockBonjour.present ? mockNative : null;
	},
}));

async function advertise(...services: Array<{ name: string; txt: Record<string, string> }>) {
	await act(async () => mockBonjour.emit("onServices", { services: JSON.stringify(services) }));
}

/** What the Tailscale API answers; every request the app makes to it is recorded. */
const tailscaleCalls: Array<[string, RequestInit | undefined]> = [];
let tailscaleAnswer = { status: 500, body: {} as unknown };
const realFetch = globalThis.fetch;
jest.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
	const url = String(input);
	if (!url.startsWith("https://api.tailscale.com/")) return realFetch(input, init);
	tailscaleCalls.push([url, init]);
	return new Response(JSON.stringify(tailscaleAnswer.body), { status: tailscaleAnswer.status });
});

function tailscaleAnswers(status: number, body: unknown) {
	tailscaleAnswer = { status, body };
}

async function content() {
	return within(await screen.findByTestId("add-server-content"));
}

beforeEach(async () => {
	mockAnswers.clear();
	mockBonjour.present = true;
	mockBonjour.started = [];
	mockBonjour.stops = 0;
	mockBonjour.listeners.clear();
	mockNative = newNative();
	(globalThis as { mdxserveSecureStore?: Map<string, string> }).mdxserveSecureStore?.clear();
	tailscaleCalls.length = 0;
	tailscaleAnswers(500, {});
	await AsyncStorage.clear();
});

afterEach(async () => {
	await act(async () => Uniwind.setTheme("light"));
});

describe.each(["light", "dark"] as const)("Add a server (%s)", (theme) => {
	beforeEach(async () => {
		await act(() => Uniwind.setTheme(theme));
	});

	it("lists a server on this network once it answers with the advertised id, and adds it on a tap", async () => {
		mockAnswers.set(LAN, { kind: "ok", info: info(ID, "Studio iMac") });
		await renderRouter(APP_ROUTES, { initialUrl: "/servers/add" });
		expect(
			await (
				await content()
			).findByText(
				"No servers found yet. A server shows up here when it is running on the same Wi-Fi.",
			),
		).toBeOnTheScreen();
		expect((await content()).getAllByText("Looking…").length).toBeGreaterThan(0);
		expect(mockBonjour.started).toEqual(["_mdxserve._tcp"]);
		await advertise({ name: "studio", txt: { v: "1", id: ID, lan: LAN } });
		expect(await (await content()).findByText("Studio iMac")).toBeOnTheScreen();
		// The address alone: a server that may write says nothing more.
		expect((await content()).getByText("mdxserve-5b0c7a4e.local")).toBeOnTheScreen();
		// Plain HTTP on the local network: one line under the address, in words.
		const warning = (await content()).getByRole("button", { name: "Not encrypted" });
		expect(StyleSheet.flatten(warning.props.style)).not.toHaveProperty("borderWidth");
		await fireEvent.press((await content()).getByRole("button", { name: "Add Studio iMac" }));
		expect(await (await content()).findByText("Added")).toBeOnTheScreen();
		// Polled outside act: an async waitFor callback overlaps React's act scopes.
		const stored = JSON.parse((await AsyncStorage.getItem(SERVERS_KEY)) ?? "{}");
		expect(stored.servers?.[0]?.addresses).toEqual([
			expect.objectContaining({ url: LAN, source: "bonjour-lan" }),
		]);
	});

	it("never offers Add for an advert whose address answers as another server (I1)", async () => {
		mockAnswers.set(LAN, { kind: "ok", info: info(MINI, "impostor") });
		await renderRouter(APP_ROUTES, { initialUrl: "/servers/add" });
		await advertise({ name: "box", txt: { v: "1", id: ID, lan: LAN } });
		expect(
			await (await content()).findByText("mdxserve-5b0c7a4e.local answered as a different server"),
		).toBeOnTheScreen();
		expect((await content()).queryByRole("button", { name: /^Add box/ })).toBeNull();
	});

	it("says honestly that Expo Go cannot look on the network", async () => {
		mockBonjour.present = false;
		await renderRouter(APP_ROUTES, { initialUrl: "/servers/add" });
		expect(
			await (
				await content()
			).findByText(/this one \(Expo Go, or an older build\) cannot look for them/),
		).toBeOnTheScreen();
	});

	it("says when local network access is refused, with a way to Settings (L1)", async () => {
		const openSettings = jest.spyOn(Linking, "openSettings").mockResolvedValue();
		await renderRouter(APP_ROUTES, { initialUrl: "/servers/add" });
		await waitFor(() => expect(mockBonjour.started).toHaveLength(1));
		await act(async () =>
			mockBonjour.emit("onState", { state: "denied", message: "", code: -65570 }),
		);
		expect(
			await (await content()).findByText(/not allowed to look for servers on this network/),
		).toBeOnTheScreen();
		await fireEvent.press((await content()).getByRole("link", { name: "Turn on Local Network" }));
		expect(openSettings).toHaveBeenCalled();
	});

	it("stops browsing when the screen is left (L2)", async () => {
		await renderRouter(APP_ROUTES, { initialUrl: "/servers" });
		await act(() => router.push("/servers/add"));
		await waitFor(() => expect(mockBonjour.started).toHaveLength(1));
		await act(() => router.back());
		await waitFor(() => expect(mockBonjour.stops).toBeGreaterThan(0));
	});

	it("offers Tailscale in one line without a key, landing on the Tailscale page above the list", async () => {
		await renderRouter(APP_ROUTES, { initialUrl: "/servers/add" });
		expect(
			await (
				await content()
			).findByText(
				"Away from home? Connect Tailscale to find the servers on your tailnet from anywhere.",
			),
		).toBeOnTheScreen();
		expect((await content()).queryByText("On your tailnet")).toBeNull();
		await fireEvent.press((await content()).getByRole("link", { name: "Connect Tailscale" }));
		expect(await screen.findByTestId("tailscale-settings-content")).toBeOnTheScreen();
		expect(screen).toHavePathname("/settings/tailscale");
		await act(() => router.back());
		expect(screen).toHavePathname("/settings");
		expect(tailscaleCalls).toEqual([]);
	});

	it("lists the tailnet's mdxserve servers with a saved key, asked at port 4040 only", async () => {
		(globalThis as { mdxserveSecureStore?: Map<string, string> }).mdxserveSecureStore?.set(
			"mdxserve.tailscale-api-key",
			KEY,
		);
		tailscaleAnswers(200, {
			devices: [
				{ name: "mini.tail1.ts.net", hostname: "mini", os: "linux", connectedToControl: true },
				{ name: "nas.tail1.ts.net", hostname: "nas", os: "linux", connectedToControl: true },
				{ name: "phone.tail1.ts.net", hostname: "phone", os: "iOS", connectedToControl: true },
			],
		});
		mockAnswers.set("https://mini.tail1.ts.net:4040", {
			kind: "ok",
			info: info(MINI, "mini", "restricted"),
		});
		await renderRouter(APP_ROUTES, { initialUrl: "/servers/add" });
		expect(await (await content()).findByText("mini.tail1.ts.net · read only")).toBeOnTheScreen();
		// With a key the tailnet has its own section, and the one-liner is gone.
		expect((await content()).getByText("On your tailnet")).toBeOnTheScreen();
		expect((await content()).queryByText(/Away from home/)).toBeNull();
		// Over HTTPS: no warning.
		expect((await content()).queryByText("Not encrypted")).toBeNull();
		expect((await content()).queryByText("nas")).toBeNull();
		const [url, init] = tailscaleCalls[0] ?? [];
		expect(url).toBe("https://api.tailscale.com/api/v2/tailnet/-/devices");
		expect(init?.headers).toMatchObject({ Authorization: `Bearer ${KEY}` });
	});

	it("lists a server found both ways in each section, and adds it once from either", async () => {
		const tailnetOrigin = "https://mini.tail1.ts.net:4040";
		(globalThis as { mdxserveSecureStore?: Map<string, string> }).mdxserveSecureStore?.set(
			"mdxserve.tailscale-api-key",
			KEY,
		);
		tailscaleAnswers(200, {
			devices: [
				{ name: "mini.tail1.ts.net", hostname: "mini", os: "macOS", connectedToControl: true },
			],
		});
		mockAnswers.set(tailnetOrigin, { kind: "ok", info: info(MINI, "mini") });
		await renderRouter(APP_ROUTES, { initialUrl: "/servers/add" });
		await advertise({ name: "mini", txt: { v: "1", id: MINI, ts: tailnetOrigin } });
		await waitFor(async () =>
			expect((await content()).getAllByRole("button", { name: "Add mini" })).toHaveLength(2),
		);
		// Another advert event (a re-announcement) leaves both rows where they are.
		await advertise({ name: "mini", txt: { v: "1", id: MINI, ts: tailnetOrigin } });
		expect((await content()).getAllByRole("button", { name: "Add mini" })).toHaveLength(2);
		await fireEvent.press(
			(await content()).getAllByRole("button", { name: "Add mini" })[0] as never,
		);
		await waitFor(async () => expect((await content()).getAllByText("Added")).toHaveLength(2));
		const stored = JSON.parse((await AsyncStorage.getItem(SERVERS_KEY)) ?? "{}");
		expect(stored.servers).toHaveLength(1);
	});

	it("says when Tailscale rejects the saved key, with the same way to Settings", async () => {
		(globalThis as { mdxserveSecureStore?: Map<string, string> }).mdxserveSecureStore?.set(
			"mdxserve.tailscale-api-key",
			KEY,
		);
		tailscaleAnswers(401, { message: "API token invalid" });
		await renderRouter(APP_ROUTES, { initialUrl: "/servers/add" });
		expect(await (await content()).findByText(/Tailscale rejected the API key/)).toBeOnTheScreen();
		await fireEvent.press((await content()).getByRole("link", { name: "Add a new key" }));
		expect(screen).toHavePathname("/settings/tailscale");
	});

	it.each([
		["side by side at the default text size", 1, "row"],
		["stacked at the largest text sizes", 2.5, "column"],
	] as const)(
		"puts Scan a code and Add manually at the top, %s, each 44 points tall",
		async (_, fontScale, direction) => {
			// A folded iPhone Duo: 382 points of content beside the rail.
			const before = Dimensions.get("window");
			const folded = { width: 382, height: 667, scale: 3, fontScale };
			Dimensions.set({ window: folded, screen: folded });
			await renderRouter(APP_ROUTES, { initialUrl: "/servers/add" });
			const scan = await (await content()).findByRole("button", { name: "Scan a code" });
			const manual = (await content()).getByRole("button", { name: "Add manually" });
			for (const action of [scan, manual]) {
				expect(StyleSheet.flatten(action.props.style)).toMatchObject({ minHeight: 44 });
			}
			expect(StyleSheet.flatten(screen.getByTestId("add-actions").props.style)).toMatchObject({
				flexDirection: direction,
			});
			await fireEvent.press(scan);
			expect(screen).toHavePathname("/servers/scan");
			Dimensions.set({ window: before, screen: before });
		},
	);

	it("keeps a long name and address on one line each, beside the button", async () => {
		const long = "a-very-long-server-name-that-would-otherwise-wrap-across-the-row";
		mockAnswers.set(LAN, { kind: "ok", info: info(ID, long) });
		await renderRouter(APP_ROUTES, { initialUrl: "/servers/add" });
		await advertise({ name: "studio", txt: { v: "1", id: ID, lan: LAN } });
		const name = await (await content()).findByText(long);
		expect(name.props.numberOfLines).toBe(1);
		const host = (await content()).getByText("mdxserve-5b0c7a4e.local");
		expect(host.props).toMatchObject({ numberOfLines: 1, ellipsizeMode: "middle" });
		expect((await content()).getByRole("button", { name: `Add ${long}` })).toBeOnTheScreen();
	});

	it("keeps the tailnet's servers through a failed listing, and empties the list on a successful one without them", async () => {
		(globalThis as { mdxserveSecureStore?: Map<string, string> }).mdxserveSecureStore?.set(
			"mdxserve.tailscale-api-key",
			KEY,
		);
		const mini = {
			name: "mini.tail1.ts.net",
			hostname: "mini",
			os: "linux",
			connectedToControl: true,
		};
		tailscaleAnswers(200, { devices: [mini] });
		mockAnswers.set("https://mini.tail1.ts.net:4040", { kind: "ok", info: info(MINI, "mini") });
		await renderRouter(APP_ROUTES, { initialUrl: "/servers/add" });
		expect(await (await content()).findByText("mini")).toBeOnTheScreen();
		// The Tailscale API is unreachable on the next listing: the row stays as it was.
		tailscaleAnswers(503, { message: "unavailable" });
		await act(async () => {
			jest.advanceTimersByTime(61_000);
		});
		await waitFor(() => expect(tailscaleCalls.length).toBeGreaterThan(1));
		await act(async () => {});
		expect((await content()).getByText("mini")).toBeOnTheScreen();
		// A listing that succeeds without it is the answer: the section is empty.
		tailscaleAnswers(200, { devices: [] });
		await act(async () => {
			jest.advanceTimersByTime(61_000);
		});
		await waitFor(async () => expect((await content()).queryByText("mini")).toBeNull());
		expect(
			(await content()).getByText("No computers on your tailnet are online."),
		).toBeOnTheScreen();
	});

	it("asks a found server again on Add, and saves nothing when it no longer answers", async () => {
		mockAnswers.set(LAN, { kind: "ok", info: info(ID, "Studio iMac") });
		await renderRouter(APP_ROUTES, { initialUrl: "/servers/add" });
		await advertise({ name: "studio", txt: { v: "1", id: ID, lan: LAN } });
		const add = await (await content()).findByRole("button", { name: "Add Studio iMac" });
		mockAnswers.delete(LAN);
		await fireEvent.press(add);
		expect(
			await (
				await content()
			).findByText(/No mdxserve server answered at http:\/\/mdxserve-5b0c7a4e.local:4040/),
		).toBeOnTheScreen();
		expect(await AsyncStorage.getItem(SERVERS_KEY)).toBeNull();
	});

	it.each(["inactive", "background"] as const)(
		"keeps the found servers on screen while the app is %s and when it comes back",
		async (away) => {
			const appStates: Array<(status: string) => void> = [];
			// AppState is a mock already: wrap its implementation and put it back after.
			const listen = jest.mocked(AppState.addEventListener);
			const original = listen.getMockImplementation();
			listen.mockImplementation((event, listener) => {
				appStates.push(listener as (status: string) => void);
				return original?.(event, listener) ?? ({ remove: () => {} } as never);
			});
			mockAnswers.set(LAN, { kind: "ok", info: info(ID, "Studio iMac") });
			await renderRouter(APP_ROUTES, { initialUrl: "/servers/add" });
			await advertise({ name: "studio", txt: { v: "1", id: ID, lan: LAN } });
			expect(await (await content()).findByText("Studio iMac")).toBeOnTheScreen();
			const empty =
				"No servers found yet. A server shows up here when it is running on the same Wi-Fi.";
			await act(async () => {
				for (const listener of appStates) listener(away);
			});
			await act(async () => {
				jest.advanceTimersByTime(2000);
			});
			expect((await content()).getByText("Studio iMac")).toBeOnTheScreen();
			expect((await content()).queryByText(empty)).toBeNull();
			// The browse carries on under a system prompt or the app switcher; only the background stops it.
			expect(mockBonjour.stops).toBe(away === "background" ? 1 : 0);
			await act(async () => {
				for (const listener of appStates) listener("active");
			});
			expect((await content()).getByText("Studio iMac")).toBeOnTheScreen();
			expect((await content()).queryByText(empty)).toBeNull();
			if (original) listen.mockImplementation(original);
		},
	);

	it("still shows the empty state when a ready browse finds nothing after finding something", async () => {
		mockAnswers.set(LAN, { kind: "ok", info: info(ID, "Studio iMac") });
		await renderRouter(APP_ROUTES, { initialUrl: "/servers/add" });
		await act(async () => mockBonjour.emit("onState", { state: "browsing", message: "", code: 0 }));
		await advertise({ name: "studio", txt: { v: "1", id: ID, lan: LAN } });
		expect(await (await content()).findByText("Studio iMac")).toBeOnTheScreen();
		await advertise();
		expect(
			await (
				await content()
			).findByText(
				"No servers found yet. A server shows up here when it is running on the same Wi-Fi.",
			),
		).toBeOnTheScreen();
	});

	it("opens the address form from Add manually", async () => {
		await renderRouter(APP_ROUTES, { initialUrl: "/servers/add" });
		await fireEvent.press(await (await content()).findByRole("button", { name: "Add manually" }));
		expect(await screen.findByLabelText("Server address")).toBeOnTheScreen();
		expect(screen).toHavePathname("/servers/add-address");
	});
});

describe("the Add a server screen's classes", () => {
	it.each(["light", "dark"])(
		"are all in the compiled stylesheet with usable values (%s)",
		(theme) => {
			const { classes } = resolveTheme(loadCompiledStylesheet(), theme);
			const names = [
				...classesInAppSource("app/(tabs)/servers/add.tsx"),
				...classesInAppSource("src/discovery/FoundCard.tsx"),
				...classesInAppSource("src/servers/NotEncryptedBadge.tsx"),
				...classesInAppSource("src/controls.tsx", ["SIZE_BOX", "TONE_BOX", "TONE_WORDS"]),
			];
			expect(names).toEqual(expect.arrayContaining(["text-status-warn-fg", "min-h-[44px]"]));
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
