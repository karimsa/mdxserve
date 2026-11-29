import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as fc from "fast-check";
import { act, fireEvent, renderRouter, screen } from "expo-router/testing-library";
import { Alert } from "react-native";
import { Uniwind } from "uniwind";
import type { ServerInfo } from "@mdxserve/shared/server-info";
import { SAMPLE_ORIGIN, SAMPLE_SERVER_ID } from "../src/sample-server/identity";
import { sampleServerInfo } from "../src/sample-server/lifecycle";
import { serverBlockPrefix } from "../src/document/table-storage";
import { addServer, removeServer, SERVERS_KEY, type KnownServer } from "../src/servers/store";
import { APP_ROUTES } from "./app-routes";

jest.mock("expo-constants", () => ({
	__esModule: true,
	default: { expoConfig: jest.requireActual<{ default: unknown }>("../app.config").default },
}));

const OTHER = "5b0c7a4e-2f1d-4c8b-9a3e-6d2f1b0c7a4e";

const secureStore = jest.requireMock<{
	setItemAsync: jest.Mock;
	deleteItemAsync: jest.Mock;
}>("expo-secure-store");

async function stored(): Promise<KnownServer[]> {
	const raw = await AsyncStorage.getItem(SERVERS_KEY);
	return raw === null ? [] : (JSON.parse(raw) as { servers: KnownServer[] }).servers;
}

/** Wait until `check` passes against storage, as the app writes it in the background. */
async function until(check: () => Promise<void>): Promise<void> {
	const deadline = Date.now() + 2000;
	for (;;) {
		try {
			await check();
			return;
		} catch (error) {
			if (Date.now() > deadline) throw error;
			await new Promise((resolve) => setTimeout(resolve, 10));
		}
	}
}

beforeEach(async () => {
	await AsyncStorage.clear();
	secureStore.setItemAsync.mockClear();
});

afterEach(async () => {
	await act(() => Uniwind.setTheme("light"));
});

describe.each(["light", "dark"] as const)("adding the sample server (%s)", (theme) => {
	beforeEach(async () => {
		await act(() => Uniwind.setTheme(theme));
	});

	it("from the Servers tab, adds it with no pairing and says Added (U3, S11)", async () => {
		await renderRouter(APP_ROUTES, { initialUrl: "/servers/add" });
		await fireEvent.press(await screen.findByLabelText("Add Sample server"));
		expect(await screen.findByText("Added")).toBeOnTheScreen();
		expect(screen).toHavePathname("/servers/add");
		await until(async () => expect(await stored()).toHaveLength(1));
		const [server] = await stored();
		expect(server).toMatchObject({
			id: SAMPLE_SERVER_ID,
			name: "Sample server",
			auth: "none",
			addresses: [{ url: SAMPLE_ORIGIN, source: "sample" }],
		});
		expect(server.pairedAt).toBeUndefined();
		expect(secureStore.setItemAsync).not.toHaveBeenCalled();
	});

	it("lists it in Servers as on this phone", async () => {
		await AsyncStorage.setItem(
			SERVERS_KEY,
			JSON.stringify({
				servers: addServer(
					[],
					sampleServerInfo(),
					[{ url: SAMPLE_ORIGIN, source: "sample" }],
					new Date(),
				),
			}),
		);
		await renderRouter(APP_ROUTES, { initialUrl: "/servers" });
		expect(await screen.findByLabelText("Sample server, On this phone")).toBeOnTheScreen();
	});
});

describe.each(["light", "dark"] as const)("the sample server's page (%s)", (theme) => {
	beforeEach(async () => {
		await act(() => Uniwind.setTheme(theme));
		await AsyncStorage.setItem(
			SERVERS_KEY,
			JSON.stringify({
				servers: addServer(
					[],
					sampleServerInfo(),
					[{ url: SAMPLE_ORIGIN, source: "sample" }],
					new Date(),
				),
			}),
		);
	});

	it("says it is on this phone in place of its addresses", async () => {
		await renderRouter(APP_ROUTES, { initialUrl: `/servers/${SAMPLE_SERVER_ID}` });
		expect(await screen.findByText("On this phone")).toBeOnTheScreen();
		expect(
			screen.getByText(
				"Its documents come with the app. Your comments, ticked boxes and deletions stay on this phone.",
			),
		).toBeOnTheScreen();
		expect(screen.queryByText("Addresses")).toBeNull();
		expect(screen.queryByText("Pairing")).toBeNull();
		expect(
			screen.getByText(/^mdxserve \d+\.\d+\.\d+.*, restricted permissions$/),
		).toBeOnTheScreen();
	});

	it("removes it with its own words, and deletes what it kept on this phone (U20, S23)", async () => {
		const tables = `${serverBlockPrefix(SAMPLE_SERVER_ID)}/sample/Examples/12-data-tables.mdx#t`;
		const others = `${serverBlockPrefix(OTHER)}/notes/a.md#t`;
		await AsyncStorage.multiSet([
			[tables, "{}"],
			[others, "{}"],
		]);
		const alert = jest.spyOn(Alert, "alert").mockImplementation((_title, _message, buttons) => {
			buttons?.find((button) => button.text === "Remove")?.onPress?.();
		});
		await renderRouter(APP_ROUTES, { initialUrl: `/servers/${SAMPLE_SERVER_ID}` });
		await fireEvent.press(await screen.findByLabelText("Remove Sample server"));
		expect(alert).toHaveBeenCalledWith(
			"Remove Sample server?",
			"Its comments and changes are deleted from this phone. You can add it again from Add a server.",
			expect.anything(),
		);
		await until(async () => expect(await stored()).toEqual([]));
		await until(async () => expect(await AsyncStorage.getItem(tables)).toBeNull());
		expect(await AsyncStorage.getItem(others)).toBe("{}");
		expect(secureStore.setItemAsync).not.toHaveBeenCalled();
		alert.mockRestore();
	});
});

const OTHER_INFO: ServerInfo = {
	id: OTHER,
	name: "Studio",
	version: "0.7.0",
	permissions: "full",
	mermaidVersion: "10.9.8",
	treeSchemaVersion: 1,
	tailnetUrls: [],
};

describe("the server list", () => {
	it("holds at most one sample server through any adds and removes (S10)", () => {
		const step = fc.constantFrom("add-sample", "remove-sample", "add-other", "remove-other");
		fc.assert(
			fc.property(fc.array(step, { maxLength: 12 }), (steps) => {
				let servers: KnownServer[] = [];
				for (const action of steps) {
					const now = new Date();
					if (action === "add-sample")
						servers = addServer(
							servers,
							sampleServerInfo(),
							[{ url: SAMPLE_ORIGIN, source: "sample" }],
							now,
						);
					else if (action === "add-other")
						servers = addServer(
							servers,
							OTHER_INFO,
							[{ url: "https://studio.ts.net", source: "manual" }],
							now,
						);
					else
						servers = removeServer(servers, action === "remove-sample" ? SAMPLE_SERVER_ID : OTHER);
				}
				const samples = servers.filter((server) => server.id === SAMPLE_SERVER_ID);
				expect(samples.length).toBeLessThanOrEqual(1);
				for (const sample of samples)
					expect(sample.addresses).toEqual([
						expect.objectContaining({ url: SAMPLE_ORIGIN, source: "sample" }),
					]);
			}),
		);
	});
});
