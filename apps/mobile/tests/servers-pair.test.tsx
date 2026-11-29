import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, fireEvent, renderRouter, screen } from "expo-router/testing-library";
import { buildAddressUrl, buildPairUrl } from "@mdxserve/shared/pairing";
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

async function scan(data: string) {
	await screen.findByTestId("qr-camera");
	await act(async () => mockCamera.onScan?.({ data }));
}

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

/** A tRPC error as the client throws it: the server's code in `data`. */
function refusal(code: string) {
	return Object.assign(new Error("refused"), { data: { code } });
}

beforeEach(async () => {
	mockAnswers.clear();
	mockRedeem.asked = [];
	mockCamera.onScan = undefined;
	keychain()?.clear();
	await AsyncStorage.clear();
});

describe("pairing by scanning the code mdxserve pair prints (A3)", () => {
	it("shows the server, pairs on Pair, keeps the tokens in the keychain only, and says so (P8)", async () => {
		mockAnswers.set(TAILNET, { kind: "ok", info: info() });
		mockRedeem.answer = async () => redeemed();
		await renderRouter(APP_ROUTES, { initialUrl: "/servers/scan" });
		await scan(buildPairUrl(TAILNET, CODE));
		expect(await screen.findByText("box")).toBeOnTheScreen();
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
				"This code was already used. If that was not you, run mdxserve unpair --all on the computer.",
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
