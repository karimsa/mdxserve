import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Alert, StyleSheet } from "react-native";
import { act, fireEvent, renderRouter, screen, waitFor, within } from "expo-router/testing-library";
import { buildAddressUrl, buildAppPairUrl, buildPairUrl } from "@mdxserve/shared/pairing";
import { router } from "expo-router";
import { redirectSystemPath } from "../app/+native-intent";
import type { ServerInfo } from "@mdxserve/shared/server-info";
import { APP_ROUTES } from "./app-routes";
import type { ProbeResult } from "../src/servers/connection";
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
/** Answers that come only when a test says so, taken once. */
const mockSlow = new Map<string, Promise<ProbeResult>>();
/** Every origin the app asked for getServerInfo. */
const mockProbed: string[] = [];
jest.mock("../src/servers/probe", () => ({
	createProbe: () => async (origin: string) => {
		mockProbed.push(origin);
		const slow = mockSlow.get(origin);
		if (slow !== undefined) {
			mockSlow.delete(origin);
			return slow;
		}
		return mockAnswers.get(origin) ?? { kind: "failed", cause: "could not connect" };
	},
}));

/** What redeemPairing does, and what it was asked. */
const mockRedeem: { asked: unknown[]; answer: () => Promise<unknown> } = {
	asked: [],
	answer: async () => ({}),
};
/** How many times the app told a server to end a session. */
const mockEnded = { count: 0 };
jest.mock("@mdxserve/client/api", () => ({
	createApiClient: () => ({
		redeemPairing: {
			mutate: (input: unknown) => {
				mockRedeem.asked.push(input);
				return mockRedeem.answer();
			},
		},
		endSession: {
			mutate: async () => {
				mockEnded.count += 1;
				return { ended: true };
			},
		},
	}),
}));

const mockCamera: { onScan: ((result: { data: string }) => void) | undefined } = {
	onScan: undefined,
};
/** The camera permission the scanner sees: granted unless a test says otherwise. */
const GRANTED = { granted: true, canAskAgain: true };
const mockPermission: { current: { granted: boolean; canAskAgain: boolean } } = {
	current: GRANTED,
};
jest.mock("expo-camera", () => {
	const { createElement } = jest.requireActual<typeof import("react")>("react");
	const { View } = jest.requireActual<typeof import("react-native")>("react-native");
	return {
		useCameraPermissions: () => [mockPermission.current, async () => {}, async () => {}],
		CameraView: (props: {
			testID?: string;
			onBarcodeScanned?: (result: { data: string }) => void;
		}) => {
			mockCamera.onScan = props.onBarcodeScanned;
			return createElement(View, { testID: props.testID });
		},
	};
});

async function scan(data: string) {
	await screen.findByTestId("qr-camera");
	await act(async () => mockCamera.onScan?.({ data }));
}

const keychain = () =>
	(globalThis as { mdxserveSecureStore?: Map<string, string> }).mdxserveSecureStore;

/** The server as the list keeps it once it was paired. */
function known() {
	return {
		id: ID,
		name: "box",
		version: "0.7.0",
		permissions: "full",
		treeSchemaVersion: 1,
		auth: "jwt",
		addedAt: "2026-11-27T12:00:00.000Z",
		pairedAt: "2026-11-27T12:00:00.000Z",
		addresses: [{ url: TAILNET, source: "qr" }],
	};
}

function redeemed() {
	return {
		serverId: ID,
		serverName: "box",
		authTokenExpiresIn: 3600,
		refreshTokenExpiresIn: 30 * 86_400,
		tokens: { authToken: TOKEN("auth"), refreshToken: TOKEN("refresh") },
	};
}

/** A tRPC error as the client throws it: the server's code in `data`. */
function refusal(code: string) {
	return Object.assign(new Error("refused"), { data: { code } });
}

beforeEach(async () => {
	mockAnswers.clear();
	mockProbed.length = 0;
	mockSlow.clear();
	mockEnded.count = 0;
	mockRedeem.asked = [];
	mockCamera.onScan = undefined;
	mockPermission.current = GRANTED;
	keychain()?.clear();
	await AsyncStorage.clear();
});

describe("pairing by scanning the code mdxserve pair prints (A3)", () => {
	it("shows the server, pairs on Pair, keeps the tokens in the keychain only, and says so (P8)", async () => {
		mockAnswers.set(TAILNET, { kind: "ok", info: info() });
		mockRedeem.answer = async () => redeemed();
		await renderRouter(APP_ROUTES, { initialUrl: "/servers/scan" });
		await scan(buildPairUrl(TAILNET, CODE));
		expect(await screen.findByText("Pair with box?")).toBeOnTheScreen();
		expect(screen.getByText("box.tail1.ts.net:4040")).toBeOnTheScreen();
		expect(screen.queryByText("Not encrypted")).toBeNull();
		expect(mockRedeem.asked).toEqual([]);
		await fireEvent.press(screen.getByRole("button", { name: "Pair with box" }));
		expect(await screen.findByText("Paired with box")).toBeOnTheScreen();
		expect(mockRedeem.asked).toEqual([
			expect.objectContaining({ code: CODE, respondWith: "body" }),
		]);
		expect(keychain()?.get(`mdxserve.session.${ID}`)).toContain(TOKEN("refresh"));
		const stored = (await AsyncStorage.getItem(SERVERS_KEY)) ?? "";
		expect(JSON.parse(stored).servers[0]).toMatchObject({
			id: ID,
			auth: "jwt",
			addresses: [{ url: TAILNET, source: "qr" }],
		});
		expect(JSON.parse(stored).servers[0].pairedAt).toBeDefined();
		expect(stored).not.toContain("xxxxxxxx");
	});

	it("says a used code was used, with what to do if that was not the reader", async () => {
		mockAnswers.set(TAILNET, { kind: "ok", info: info() });
		mockRedeem.answer = async () => {
			throw refusal("CONFLICT");
		};
		await renderRouter(APP_ROUTES, { initialUrl: "/servers/scan" });
		await scan(buildPairUrl(TAILNET, CODE));
		await fireEvent.press(await screen.findByRole("button", { name: "Pair with box" }));
		expect(
			await screen.findByText(
				"This code was already used. If that was not you, run mdxserve devices unpair --all on the computer.",
			),
		).toBeOnTheScreen();
		expect(keychain()?.size ?? 0).toBe(0);
	});

	it("marks a plain HTTP server Not encrypted before pairing (A5)", async () => {
		mockAnswers.set(LAN, { kind: "ok", info: info() });
		await renderRouter(APP_ROUTES, { initialUrl: "/servers/scan" });
		await scan(buildPairUrl(LAN, CODE));
		expect(await screen.findByRole("button", { name: "Not encrypted" })).toBeOnTheScreen();
	});

	it("refuses an answer that names another server", async () => {
		mockAnswers.set(TAILNET, { kind: "ok", info: info() });
		mockRedeem.answer = async () => ({
			...redeemed(),
			serverId: "0d6f3b1a-8c2e-4f5d-a7b9-1e3c5a7b9d0f",
		});
		await renderRouter(APP_ROUTES, { initialUrl: "/servers/scan" });
		await scan(buildPairUrl(TAILNET, CODE));
		await fireEvent.press(await screen.findByRole("button", { name: "Pair with box" }));
		expect(
			await screen.findByText("box.tail1.ts.net:4040 answered as a different server."),
		).toBeOnTheScreen();
		expect(keychain()?.size ?? 0).toBe(0);
	});

	it("says an address code of a server that needs pairing is not enough", async () => {
		mockAnswers.set(TAILNET, { kind: "ok", info: info() });
		await renderRouter(APP_ROUTES, { initialUrl: "/servers/scan" });
		await scan(buildAddressUrl({ origin: TAILNET, serverId: ID }));
		expect(
			await screen.findByText(
				"box needs pairing. On its computer run mdxserve pair, and scan the code it shows.",
			),
		).toBeOnTheScreen();
	});

	it("keeps scanning past a code that is not one mdxserve prints", async () => {
		await renderRouter(APP_ROUTES, { initialUrl: "/servers/scan" });
		await scan("https://box.ts.net/pair?code=short");
		expect(await screen.findByText("That code is not one mdxserve prints.")).toBeOnTheScreen();
		expect(screen.getByTestId("qr-camera")).toBeOnTheScreen();
	});
});

describe("a code saves a server only once the phone reached it (and redeemed it)", () => {
	async function savedServers(): Promise<unknown[]> {
		return JSON.parse((await AsyncStorage.getItem(SERVERS_KEY)) ?? '{"servers":[]}').servers;
	}

	it.each([
		["127.0.0.1", "http://127.0.0.1:4040"],
		["localhost", "http://localhost:4040"],
		["::1", "http://[::1]:4040"],
	])(
		"refuses a code for %s before asking anything, and says how to reach the server",
		async (_, origin) => {
			await renderRouter(APP_ROUTES, { initialUrl: "/servers/scan" });
			await scan(buildPairUrl(origin, CODE));
			expect(
				await screen.findByText(/only works on the computer itself.*tailscale serve.*--host/),
			).toBeOnTheScreen();
			expect(mockProbed).toEqual([]);
			expect(mockRedeem.asked).toEqual([]);
			expect(await savedServers()).toEqual([]);
		},
	);

	it("saves nothing when the address does not answer, and offers Try again", async () => {
		await renderRouter(APP_ROUTES, { initialUrl: "/servers/scan" });
		await scan(buildPairUrl(TAILNET, CODE));
		expect(
			await screen.findByText(/No mdxserve server answered at box.tail1.ts.net:4040/),
		).toBeOnTheScreen();
		expect(await savedServers()).toEqual([]);
		expect(keychain()?.size ?? 0).toBe(0);
		// The server comes up: Try again asks once more, and the code can be paired.
		mockAnswers.set(TAILNET, { kind: "ok", info: info() });
		await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
		expect(await screen.findByRole("button", { name: "Pair with box" })).toBeOnTheScreen();
	});

	it("saves nothing when the redeem gets no answer, and Try again pairs with the same code", async () => {
		mockAnswers.set(TAILNET, { kind: "ok", info: info() });
		mockRedeem.answer = async () => {
			throw new TypeError("Network request failed");
		};
		await renderRouter(APP_ROUTES, { initialUrl: "/servers/scan" });
		await scan(buildPairUrl(TAILNET, CODE));
		await fireEvent.press(await screen.findByRole("button", { name: "Pair with box" }));
		expect(
			await screen.findByText(/No answer from box.tail1.ts.net:4040 while pairing/),
		).toBeOnTheScreen();
		expect(await savedServers()).toEqual([]);
		mockRedeem.answer = async () => redeemed();
		await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
		expect(await screen.findByText("Paired with box")).toBeOnTheScreen();
		expect(mockRedeem.asked).toHaveLength(2);
	});

	it("adds no server when the keychain refuses the tokens, and ends that pairing on the server", async () => {
		mockAnswers.set(TAILNET, { kind: "ok", info: info() });
		mockRedeem.answer = async () => redeemed();
		const secureStore = jest.requireMock<{ setItemAsync: jest.Mock }>("expo-secure-store");
		secureStore.setItemAsync.mockImplementationOnce(async () => {
			throw new Error("errSecInteractionNotAllowed");
		});
		await renderRouter(APP_ROUTES, { initialUrl: "/servers/scan" });
		await scan(buildPairUrl(TAILNET, CODE));
		await fireEvent.press(await screen.findByRole("button", { name: "Pair with box" }));
		expect(
			await screen.findByText(/could not keep the pairing in its keychain, so nothing was added/),
		).toBeOnTheScreen();
		expect(await savedServers()).toEqual([]);
		expect(keychain()?.size ?? 0).toBe(0);
		expect(mockEnded.count).toBe(1);
	});

	it("says nothing was added when the server list cannot be saved, and ends that pairing", async () => {
		mockAnswers.set(TAILNET, { kind: "ok", info: info() });
		mockRedeem.answer = async () => redeemed();
		await renderRouter(APP_ROUTES, { initialUrl: "/servers/scan" });
		await scan(buildPairUrl(TAILNET, CODE));
		const pairButton = await screen.findByRole("button", { name: "Pair with box" });
		jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error("disk full"));
		await fireEvent.press(pairButton);
		expect(await screen.findByText(/disk full/)).toBeOnTheScreen();
		expect(screen.queryByText("Paired with box")).toBeNull();
		expect(await savedServers()).toEqual([]);
		expect(keychain()?.size ?? 0).toBe(0);
		expect(mockEnded.count).toBe(1);
	});

	it("keeps the working pairing when a new one for the same server cannot be saved", async () => {
		const saved = {
			authToken: TOKEN("auth-old"),
			authExpiresAt: Date.now() + 3600_000,
			refreshToken: TOKEN("refresh-old"),
			refreshExpiresAt: Date.now() + 86_400_000,
			pairedOver: "https",
		};
		await AsyncStorage.setItem(SERVERS_KEY, JSON.stringify({ servers: [known()] }));
		keychain()?.set(`mdxserve.session.${ID}`, JSON.stringify(saved));
		mockAnswers.set(TAILNET, { kind: "ok", info: info() });
		mockRedeem.answer = async () => redeemed();
		await renderRouter(APP_ROUTES, { initialUrl: "/servers/scan" });
		await scan(buildPairUrl(TAILNET, CODE));
		const pairButton = await screen.findByRole("button", { name: "Pair with box" });
		jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error("disk full"));
		await fireEvent.press(pairButton);
		expect(await screen.findByText(/disk full/)).toBeOnTheScreen();
		expect(JSON.parse(keychain()?.get(`mdxserve.session.${ID}`) ?? "{}")).toEqual(saved);
		// Only the new pairing is ended on the server.
		expect(mockEnded.count).toBe(1);
	});

	it("keeps a server's pairing when its removal cannot be saved", async () => {
		const saved = {
			authToken: TOKEN("auth-old"),
			authExpiresAt: Date.now() + 3600_000,
			refreshToken: TOKEN("refresh-old"),
			refreshExpiresAt: Date.now() + 86_400_000,
			pairedOver: "https",
		};
		await AsyncStorage.setItem(SERVERS_KEY, JSON.stringify({ servers: [known()] }));
		keychain()?.set(`mdxserve.session.${ID}`, JSON.stringify(saved));
		const alert = jest.spyOn(Alert, "alert").mockImplementation((_title, _message, buttons) => {
			buttons?.find((button) => button.text === "Remove")?.onPress?.();
		});
		await renderRouter(APP_ROUTES, { initialUrl: `/servers/${ID}` });
		const removeButton = await screen.findByLabelText("Remove box");
		jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error("disk full"));
		await fireEvent.press(removeButton);
		expect(await screen.findByText(/disk full/)).toBeOnTheScreen();
		expect(JSON.parse(keychain()?.get(`mdxserve.session.${ID}`) ?? "{}")).toEqual(saved);
		expect(mockEnded.count).toBe(0);
		alert.mockRestore();
	});

	it("ends the session a different server gave, and saves nothing", async () => {
		mockAnswers.set(TAILNET, { kind: "ok", info: info() });
		mockRedeem.answer = async () => ({
			...redeemed(),
			serverId: "0d6f3b1a-8c2e-4f5d-a7b9-1e3c5a7b9d0f",
		});
		await renderRouter(APP_ROUTES, { initialUrl: "/servers/scan" });
		await scan(buildPairUrl(TAILNET, CODE));
		await fireEvent.press(await screen.findByRole("button", { name: "Pair with box" }));
		await screen.findByText(/answered as a different server/);
		expect(await savedServers()).toEqual([]);
		expect(mockEnded.count).toBe(1);
	});
});

it("explains how to pair at the computer, and opens the scanner (A4)", async () => {
	await renderRouter(APP_ROUTES, { initialUrl: "/servers/pair?name=box" });
	expect(
		await screen.findByText(
			"On box, run mdxserve pair in a terminal. Then scan the code it shows.",
		),
	).toBeOnTheScreen();
	await fireEvent.press(screen.getByRole("button", { name: "Scan the code" }));
	expect(await screen.findByTestId("qr-camera")).toBeOnTheScreen();
});

describe("Add manually from the scanner", () => {
	async function opensManualEntry() {
		const link = await screen.findByRole("link", { name: "Add manually" });
		expect(StyleSheet.flatten(link.props.style)).toMatchObject({ minHeight: 44 });
		await fireEvent.press(link);
		expect(screen).toHavePathname("/servers/add-address");
	}

	it("is there while the camera runs, below it", async () => {
		await renderRouter(APP_ROUTES, { initialUrl: "/servers/scan" });
		await screen.findByTestId("qr-camera");
		await opensManualEntry();
	});

	it.each([
		["before the camera was allowed", { granted: false, canAskAgain: true }],
		["when the camera was refused", { granted: false, canAskAgain: false }],
	])("is there %s", async (_, permission) => {
		mockPermission.current = permission;
		await renderRouter(APP_ROUTES, { initialUrl: "/servers/scan" });
		await opensManualEntry();
	});

	it("is there after a failed scan", async () => {
		await renderRouter(APP_ROUTES, { initialUrl: "/servers/scan" });
		await scan(buildPairUrl(TAILNET, CODE));
		await screen.findByText(/No mdxserve server answered/);
		await opensManualEntry();
	});
});

describe("a pairing link pasted into Add by address", () => {
	async function paste(text: string) {
		await renderRouter(APP_ROUTES, { initialUrl: "/servers/add-address" });
		const field = await screen.findByLabelText("Server address");
		await fireEvent.changeText(field, text);
		await fireEvent.press(screen.getByRole("button", { name: "Add" }));
	}

	it("pairs on Add with no card to confirm, and keeps the code off the screen and the route", async () => {
		mockAnswers.set(TAILNET, { kind: "ok", info: info() });
		mockRedeem.answer = async () => redeemed();
		await paste(`  ${buildPairUrl(TAILNET, CODE)}\n`);
		expect(await screen.findByText("Paired with box")).toBeOnTheScreen();
		expect(screen.queryByRole("button", { name: "Pair with box" })).toBeNull();
		// Only the link's origin is asked, never its path or code.
		expect(new Set(mockProbed)).toEqual(new Set([TAILNET]));
		expect(mockRedeem.asked).toEqual([expect.objectContaining({ code: CODE })]);
		expect(keychain()?.get(`mdxserve.session.${ID}`)).toContain(TOKEN("refresh"));
		// Encrypted: no note about plain HTTP.
		expect(screen.queryByText(/plain HTTP/)).toBeNull();
		expect(screen).toHavePathname("/servers/add-address");
		expect(screen).toHaveSearchParams({});
		expect(screen.queryByText(CODE, { exact: false })).toBeNull();
		expect(screen.queryByDisplayValue(CODE, { exact: false })).toBeNull();
	});

	it("says a plain HTTP pairing is not encrypted when it succeeds", async () => {
		mockAnswers.set(LAN, { kind: "ok", info: info() });
		mockRedeem.answer = async () => redeemed();
		await paste(buildPairUrl(LAN, CODE));
		expect(await screen.findByText("Paired with box")).toBeOnTheScreen();
		expect(screen.getByText(/This address is plain HTTP/)).toBeOnTheScreen();
	});

	it("shows it is busy on the entry screen while it pairs", async () => {
		mockAnswers.set(TAILNET, { kind: "ok", info: info() });
		let answer: (value: unknown) => void = () => {};
		mockRedeem.answer = () => new Promise((resolve) => (answer = resolve));
		await paste(buildPairUrl(TAILNET, CODE));
		const busy = await screen.findByRole("button", { name: "Pairing…" });
		expect(busy.props.accessibilityState).toMatchObject({ busy: true, disabled: true });
		expect(screen.getByLabelText("Server address").props.editable).toBe(false);
		await act(async () => answer(redeemed()));
		expect(await screen.findByText("Paired with box")).toBeOnTheScreen();
	});

	it.each([
		["the server does not answer", () => {}, /No mdxserve server answered/, true],
		[
			"the code was used",
			() => {
				mockAnswers.set(TAILNET, { kind: "ok", info: info() });
				mockRedeem.answer = async () => {
					throw refusal("CONFLICT");
				};
			},
			/This code was already used/,
			false,
		],
	])("stays on the entry screen with the message when %s", async (_, given, message, retry) => {
		given();
		await paste(buildPairUrl(TAILNET, CODE));
		expect(await screen.findByText(message)).toBeOnTheScreen();
		expect(screen.getByLabelText("Server address")).toBeOnTheScreen();
		expect(screen.queryByRole("button", { name: "Try again" }) !== null).toBe(retry);
		expect(
			JSON.parse((await AsyncStorage.getItem(SERVERS_KEY)) ?? '{"servers":[]}').servers,
		).toEqual([]);
	});

	it("pairs a server already added but not paired, without a second copy", async () => {
		const { pairedAt: _, ...unpaired } = known();
		await AsyncStorage.setItem(SERVERS_KEY, JSON.stringify({ servers: [unpaired] }));
		mockAnswers.set(TAILNET, { kind: "ok", info: info() });
		mockRedeem.answer = async () => redeemed();
		await paste(buildPairUrl(TAILNET, CODE));
		await screen.findByText("Paired with box");
		const servers = JSON.parse((await AsyncStorage.getItem(SERVERS_KEY)) ?? "{}").servers;
		expect(servers).toHaveLength(1);
		expect(servers[0].pairedAt).toBeDefined();
	});

	it("refuses a loopback pairing link before asking anything, as the scanner does", async () => {
		await paste(buildPairUrl("http://127.0.0.1:4040", CODE));
		expect(await screen.findByText(/only works on the computer itself/)).toBeOnTheScreen();
		expect(mockProbed).toEqual([]);
	});

	it("adds a server that needs no pairing from its address code, with no card to confirm", async () => {
		mockAnswers.set(LAN, { kind: "ok", info: info({ auth: "none" }) });
		await paste(buildAddressUrl({ origin: LAN, serverId: ID }));
		await waitFor(() => expect(screen).toHavePathname("/servers"));
		const servers = JSON.parse((await AsyncStorage.getItem(SERVERS_KEY)) ?? "{}").servers;
		expect(servers).toEqual([expect.objectContaining({ id: ID })]);
	});

	it("says a pairing link with a broken code is not complete, and saves nothing", async () => {
		await paste(`${TAILNET}/pair?code=short`);
		expect(await screen.findByText(/not complete/)).toBeOnTheScreen();
		expect(mockProbed).toEqual([]);
	});
});

describe("pairing from the home screen", () => {
	it("returns to the home screen, which now shows the new server", async () => {
		mockAnswers.set(TAILNET, { kind: "ok", info: info() });
		mockRedeem.answer = async () => redeemed();
		await renderRouter(APP_ROUTES);
		await fireEvent.press(await screen.findByRole("button", { name: "Scan the pairing code" }));
		await scan(buildPairUrl(TAILNET, CODE));
		await fireEvent.press(await screen.findByRole("button", { name: "Pair with box" }));
		await fireEvent.press(await screen.findByRole("button", { name: "Done" }));
		expect(screen).toHavePathname("/");
		const library = within(await screen.findByTestId("library-content"));
		expect(library.queryByTestId("first-open")).toBeNull();
		expect((await library.findAllByText("box", { exact: false })).length).toBeGreaterThan(0);
	});
});

describe("an mdxserve://pair link opened from Safari or another app", () => {
	const link = (origin: string, code = CODE) => buildAppPairUrl(origin, code);

	async function openCold(url: string) {
		const initialUrl = redirectSystemPath({ path: url, initial: true });
		expect(initialUrl).toBe("/open-link");
		await renderRouter(APP_ROUTES, { initialUrl: initialUrl ?? "/" });
	}

	it("shows the server's card from a cold start, pairs on Pair, and keeps the code out of the route", async () => {
		mockAnswers.set(TAILNET, { kind: "ok", info: info() });
		mockRedeem.answer = async () => redeemed();
		await openCold(link(TAILNET));
		// Any page or app can open the link: the reader confirms what answered first.
		await fireEvent.press(await screen.findByRole("button", { name: "Pair with box" }));
		expect(await screen.findByText("Paired with box")).toBeOnTheScreen();
		expect(mockRedeem.asked).toEqual([expect.objectContaining({ code: CODE })]);
		expect(screen).toHavePathname("/open-link");
		expect(screen).toHaveSearchParams({});
		expect(screen.queryByText(CODE, { exact: false })).toBeNull();
		await fireEvent.press(screen.getByRole("button", { name: "Done" }));
		expect(screen).toHavePathname("/");
	});

	it("opens while the app is running too", async () => {
		mockAnswers.set(TAILNET, { kind: "ok", info: info() });
		await renderRouter(APP_ROUTES, { initialUrl: "/servers" });
		const target = redirectSystemPath({ path: link(TAILNET), initial: false });
		await act(async () => router.navigate(target as "/open-link"));
		expect(await screen.findByRole("button", { name: "Pair with box" })).toBeOnTheScreen();
	});

	it("uses a link once: opening the screen again finds no code", async () => {
		mockAnswers.set(TAILNET, { kind: "ok", info: info() });
		await openCold(link(TAILNET));
		await screen.findByRole("button", { name: "Pair with box" });
		await fireEvent.press(screen.getByRole("button", { name: "Cancel" }));
		expect(screen).toHavePathname("/");
		await act(async () => router.push("/open-link"));
		expect(await screen.findByText(/already used/)).toBeOnTheScreen();
		expect(mockRedeem.asked).toEqual([]);
	});

	it("refuses a loopback link before asking anything", async () => {
		await openCold(link("http://127.0.0.1:4040"));
		expect(await screen.findByText(/only works on the computer itself/)).toBeOnTheScreen();
		expect(mockProbed).toEqual([]);
	});

	it("saves nothing when the server does not answer", async () => {
		await openCold(link(TAILNET));
		expect(await screen.findByText(/No mdxserve server answered/)).toBeOnTheScreen();
		expect(
			JSON.parse((await AsyncStorage.getItem(SERVERS_KEY)) ?? '{"servers":[]}').servers,
		).toEqual([]);
	});

	it("pairs a server already added without a second copy", async () => {
		const { pairedAt: _, ...unpaired } = known();
		await AsyncStorage.setItem(SERVERS_KEY, JSON.stringify({ servers: [unpaired] }));
		mockAnswers.set(TAILNET, { kind: "ok", info: info() });
		mockRedeem.answer = async () => redeemed();
		await openCold(link(TAILNET));
		await fireEvent.press(await screen.findByRole("button", { name: "Pair with box" }));
		await screen.findByText("Paired with box");
		const servers = JSON.parse((await AsyncStorage.getItem(SERVERS_KEY)) ?? "{}").servers;
		expect(servers).toHaveLength(1);
	});

	it("shows only the latest link: a slow answer for an earlier one never replaces it", async () => {
		const OTHER = "https://other.tail1.ts.net";
		let answerFirst: (value: ProbeResult) => void = () => {};
		mockAnswers.set(OTHER, {
			kind: "ok",
			info: info({ name: "other", id: "0d6f3b1a-8c2e-4f5d-a7b9-1e3c5a7b9d0f" }),
		});
		mockSlow.set(TAILNET, new Promise<ProbeResult>((resolve) => (answerFirst = resolve)));
		await openCold(link(TAILNET));
		const target = redirectSystemPath({ path: link(OTHER), initial: false });
		await act(async () => router.navigate(target as "/open-link"));
		expect(await screen.findByRole("button", { name: "Pair with other" })).toBeOnTheScreen();
		await act(async () => answerFirst({ kind: "ok", info: info() }));
		expect(screen.queryByRole("button", { name: "Pair with box" })).toBeNull();
		expect(screen.getByRole("button", { name: "Pair with other" })).toBeOnTheScreen();
	});

	it("replaces an earlier link's card with a malformed link's refusal", async () => {
		mockAnswers.set(TAILNET, { kind: "ok", info: info() });
		await openCold(link(TAILNET));
		await screen.findByRole("button", { name: "Pair with box" });
		const target = redirectSystemPath({ path: "mdxserve://pair?code=short", initial: false });
		await act(async () => router.navigate(target as "/open-link"));
		expect(await screen.findByText("That link is not one mdxserve makes.")).toBeOnTheScreen();
		expect(screen.queryByRole("button", { name: "Pair with box" })).toBeNull();
	});

	it("refuses a malformed pairing link, and leaves every other link alone", async () => {
		expect(redirectSystemPath({ path: "mdxserve://pair?code=short", initial: true })).toBe(
			"/open-link",
		);
		expect(redirectSystemPath({ path: "mdxserve://s/abc/browse/x", initial: false })).toBe(
			"mdxserve://s/abc/browse/x",
		);
		await renderRouter(APP_ROUTES, { initialUrl: "/open-link" });
		expect(await screen.findByText("That link is not one mdxserve makes.")).toBeOnTheScreen();
		expect(mockProbed).toEqual([]);
	});
});
