import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";
import { buildAddressUrl } from "@mdxserve/shared/pairing";
import type { ServerInfo } from "@mdxserve/shared/server-info";
import { APP_ROUTES } from "./app-routes";
import type { ProbeResult } from "../src/servers/connection";
import { SERVERS_KEY } from "../src/servers/store";

jest.mock("expo-constants", () => ({
	__esModule: true,
	default: { expoConfig: jest.requireActual<{ default: unknown }>("../app.config").default },
}));

const ID = "5b0c7a4e-2f1d-4c8b-9a3e-6d2f1b0c7a4e";
const LAN = "http://192.168.1.10:4040";
const TOKEN = (name: string) => `${name}.${"x".repeat(120)}.sig`;

function info(overrides: Partial<ServerInfo> = {}): ServerInfo {
	return {
		id: ID,
		name: "box",
		version: "0.8.1",
		permissions: "full",
		mermaidVersion: "10.9.8",
		treeSchemaVersion: 1,
		tailnetUrls: [],
		auth: "open",
		...overrides,
	};
}

const mockAnswers = new Map<string, ProbeResult>();
jest.mock("../src/servers/probe", () => ({
	createProbe: () => async (origin: string) =>
		mockAnswers.get(origin) ?? { kind: "failed", cause: "could not connect" },
}));

/** What redeemPairing does, and what it was asked. */
const mockRedeem: { asked: unknown[]; answer: () => Promise<unknown> } = {
	asked: [],
	answer: async () => ({}),
};
jest.mock("@mdxserve/client/api", () => ({
	createApiClient: () => ({
		redeemPairing: {
			mutate: (input: unknown) => {
				mockRedeem.asked.push(input);
				return mockRedeem.answer();
			},
		},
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

const keychain = () =>
	(globalThis as { mdxserveSecureStore?: Map<string, string> }).mdxserveSecureStore;

function redeemed() {
	return {
		serverId: ID,
		serverName: "box",
		authTokenExpiresIn: 3600,
		refreshTokenExpiresIn: 30 * 86_400,
		tokens: { authToken: TOKEN("auth"), refreshToken: TOKEN("refresh") },
	};
}

async function savedServers(): Promise<Array<Record<string, unknown>>> {
	return JSON.parse((await AsyncStorage.getItem(SERVERS_KEY)) ?? '{"servers":[]}').servers;
}

/** A server saved by this phone (in auth mode `open` unless `auth` says), with no session in the keychain. */
async function saveOpenServer(pairedAt: string | undefined, auth = "open") {
	await AsyncStorage.setItem(
		SERVERS_KEY,
		JSON.stringify({
			version: 1,
			servers: [
				{
					id: ID,
					name: "box",
					version: "0.8.1",
					permissions: "full",
					treeSchemaVersion: 1,
					auth,
					addedAt: "2026-11-27T12:00:00.000Z",
					...(pairedAt === undefined ? {} : { pairedAt }),
					addresses: [{ url: LAN, source: "manual" }],
				},
			],
		}),
	);
}

beforeEach(async () => {
	mockAnswers.clear();
	mockRedeem.asked = [];
	mockRedeem.answer = async () => redeemed();
	mockCamera.onScan = undefined;
	keychain()?.clear();
	await AsyncStorage.clear();
});

describe("adding a server in auth mode open pairs with it", () => {
	it("pairs a typed address with no code, keeps the session and sets pairedAt", async () => {
		mockAnswers.set(LAN, { kind: "ok", info: info() });
		await renderRouter(APP_ROUTES, { initialUrl: "/servers/add-address" });
		await fireEvent.changeText(await screen.findByLabelText("Server address"), LAN);
		await fireEvent.press(screen.getByRole("button", { name: "Add" }));
		await waitFor(() => expect(screen).toHavePathname("/servers"));
		expect(mockRedeem.asked).toEqual([expect.objectContaining({ respondWith: "body" })]);
		expect(mockRedeem.asked[0]).not.toHaveProperty("code");
		expect(keychain()?.get(`mdxserve.session.${ID}`)).toContain(TOKEN("refresh"));
		const [server] = await savedServers();
		expect(server).toMatchObject({ id: ID, auth: "open" });
		expect(server?.pairedAt).toBeDefined();
	});

	it("pairs after Add on a scanned address code", async () => {
		mockAnswers.set(LAN, { kind: "ok", info: info() });
		await renderRouter(APP_ROUTES, { initialUrl: "/servers/scan" });
		await screen.findByTestId("qr-camera");
		await act(async () =>
			mockCamera.onScan?.({ data: buildAddressUrl({ origin: LAN, serverId: ID }) }),
		);
		await fireEvent.press(await screen.findByRole("button", { name: "Add box" }));
		await waitFor(() => expect(screen).toHavePathname("/servers"));
		expect(mockRedeem.asked).toHaveLength(1);
		expect((await savedServers())[0]?.pairedAt).toBeDefined();
	});

	it("saves nothing when the pairing fails, and Try again pairs", async () => {
		mockAnswers.set(LAN, { kind: "ok", info: info() });
		mockRedeem.answer = async () => {
			throw Object.assign(new Error("slow down"), { data: { code: "TOO_MANY_REQUESTS" } });
		};
		await renderRouter(APP_ROUTES, { initialUrl: "/servers/add-address" });
		await fireEvent.changeText(await screen.findByLabelText("Server address"), LAN);
		await fireEvent.press(screen.getByRole("button", { name: "Add" }));
		expect(await screen.findByText(/too many pairings lately/)).toBeOnTheScreen();
		expect(await savedServers()).toEqual([]);
		mockRedeem.answer = async () => redeemed();
		await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
		await waitFor(() => expect(screen).toHavePathname("/servers"));
		expect(await savedServers()).toHaveLength(1);
	});

	it("says to unpair a device when the server has as many as it allows", async () => {
		mockAnswers.set(LAN, { kind: "ok", info: info() });
		mockRedeem.answer = async () => {
			throw Object.assign(
				new Error(
					"This server has 32 paired devices. At its computer, unpair some: mdxserve devices unpair",
				),
				{ data: { code: "TOO_MANY_REQUESTS" } },
			);
		};
		await renderRouter(APP_ROUTES, { initialUrl: "/servers/add-address" });
		await fireEvent.changeText(await screen.findByLabelText("Server address"), LAN);
		await fireEvent.press(screen.getByRole("button", { name: "Add" }));
		expect(await screen.findByText(/unpair one with mdxserve devices unpair/)).toBeOnTheScreen();
		expect(await savedServers()).toEqual([]);
	});

	it("refuses an answer that names another server", async () => {
		mockAnswers.set(LAN, { kind: "ok", info: info() });
		mockRedeem.answer = async () => ({
			...redeemed(),
			serverId: "0d6f3b1a-8c2e-4f5d-a7b9-1e3c5a7b9d0f",
		});
		await renderRouter(APP_ROUTES, { initialUrl: "/servers/add-address" });
		await fireEvent.changeText(await screen.findByLabelText("Server address"), LAN);
		await fireEvent.press(screen.getByRole("button", { name: "Add" }));
		expect(await screen.findByText(/answered as a different server/)).toBeOnTheScreen();
		expect(await savedServers()).toEqual([]);
		expect(keychain()?.size ?? 0).toBe(0);
	});

	it("still adds a server in auth mode none with no pairing", async () => {
		mockAnswers.set(LAN, { kind: "ok", info: info({ auth: "none" }) });
		await renderRouter(APP_ROUTES, { initialUrl: "/servers/add-address" });
		await fireEvent.changeText(await screen.findByLabelText("Server address"), LAN);
		await fireEvent.press(screen.getByRole("button", { name: "Add" }));
		await waitFor(() => expect(screen).toHavePathname("/servers"));
		expect(mockRedeem.asked).toEqual([]);
		expect((await savedServers())[0]?.pairedAt).toBeUndefined();
	});
});

describe("a saved server in auth mode open with no session", () => {
	it("says it was unpaired once paired, and redeems only when Pair again is pressed", async () => {
		await saveOpenServer("2026-11-27T12:00:00.000Z");
		mockAnswers.set(LAN, { kind: "ok", info: info() });
		await renderRouter(APP_ROUTES, { initialUrl: `/servers/${ID}` });
		expect(await screen.findByText("This iPhone was unpaired from box.")).toBeOnTheScreen();
		expect(mockRedeem.asked).toEqual([]);
		await fireEvent.press(screen.getByRole("button", { name: "Pair again" }));
		await waitFor(() => expect(mockRedeem.asked).toHaveLength(1));
		await waitFor(() => expect(keychain()?.get(`mdxserve.session.${ID}`)).toBeDefined());
	});

	it("shows Pair again in a folder, and redeems nothing until it is pressed", async () => {
		await saveOpenServer("2026-11-27T12:00:00.000Z");
		mockAnswers.set(LAN, { kind: "ok", info: info() });
		await renderRouter(APP_ROUTES, { initialUrl: `/s/${ID}/browse/docs` });
		expect(await screen.findByText("This iPhone was unpaired from box")).toBeOnTheScreen();
		expect(mockRedeem.asked).toEqual([]);
		await fireEvent.press(screen.getByRole("button", { name: "Pair again" }));
		await waitFor(() => expect(mockRedeem.asked).toHaveLength(1));
	});

	it("pairs on its own when this phone never paired with it", async () => {
		await saveOpenServer(undefined);
		mockAnswers.set(LAN, { kind: "ok", info: info() });
		await renderRouter(APP_ROUTES, { initialUrl: `/s/${ID}/browse/docs` });
		await waitFor(() => expect(mockRedeem.asked).toHaveLength(1));
		await waitFor(async () => expect((await savedServers())[0]?.pairedAt).toBeDefined());
	});

	it("pairs on its own from the Library home when this phone never paired with it", async () => {
		await saveOpenServer(undefined);
		mockAnswers.set(LAN, { kind: "ok", info: info() });
		await renderRouter(APP_ROUTES, { initialUrl: "/" });
		await waitFor(() => expect(mockRedeem.asked).toHaveLength(1));
		await waitFor(async () => expect((await savedServers())[0]?.pairedAt).toBeDefined());
	});

	it("never pairs on its own from the Library home once its pairing ended", async () => {
		await saveOpenServer("2026-11-27T12:00:00.000Z");
		mockAnswers.set(LAN, { kind: "ok", info: info() });
		await renderRouter(APP_ROUTES, { initialUrl: "/" });
		expect(await screen.findByText(/This iPhone was unpaired from box/)).toBeOnTheScreen();
		expect(mockRedeem.asked).toEqual([]);
	});

	it("pairs on its own with a server saved as none that now says open", async () => {
		await saveOpenServer(undefined, "none");
		mockAnswers.set(LAN, { kind: "ok", info: info() });
		await renderRouter(APP_ROUTES, { initialUrl: `/s/${ID}/browse/docs` });
		await waitFor(() => expect(mockRedeem.asked).toHaveLength(1));
	});
});

describe("a saved server that needs a pairing code", () => {
	it.each(["jwt", "code"])("keeps saying to pair at the computer in auth mode %s", async (auth) => {
		await AsyncStorage.setItem(
			SERVERS_KEY,
			JSON.stringify({
				version: 1,
				servers: [
					{
						id: ID,
						name: "box",
						version: "0.8.1",
						permissions: "full",
						treeSchemaVersion: 1,
						auth,
						addedAt: "2026-11-27T12:00:00.000Z",
						pairedAt: "2026-11-27T12:00:00.000Z",
						addresses: [{ url: LAN, source: "manual" }],
					},
				],
			}),
		);
		await renderRouter(APP_ROUTES, { initialUrl: `/servers/${ID}` });
		expect(await screen.findByText(/Pair again at your computer/)).toBeOnTheScreen();
		expect(screen.queryByRole("button", { name: "Pair again" })).toBeNull();
		expect(mockRedeem.asked).toEqual([]);
	});
});
