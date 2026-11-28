import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, fireEvent, renderRouter, screen, within } from "expo-router/testing-library";
import { router } from "expo-router";
import { Alert } from "react-native";
import { Uniwind } from "uniwind";
import { APP_ROUTES } from "./app-routes";

jest.mock("expo-constants", () => ({
	__esModule: true,
	ExecutionEnvironment:
		jest.requireActual<typeof import("expo-constants")>("expo-constants").ExecutionEnvironment,
	default: { expoConfig: jest.requireActual<{ default: unknown }>("../app.config").default },
}));

const KEY = "tskey-api-kExAmPlE1CNTRL-0123456789abcdefSECRET";
const KEYCHAIN_ITEM = "mdxserve.tailscale-api-key";

function keychain(): Map<string, string> {
	const items = (globalThis as { mdxserveSecureStore?: Map<string, string> }).mdxserveSecureStore;
	if (items === undefined) throw new Error("tests/setup/expo-secure-store.js did not run");
	return items;
}

const tailscaleCalls: Array<[string, RequestInit | undefined]> = [];
const otherRequests: Array<[string, RequestInit | undefined]> = [];
let tailscaleAnswer = { status: 200, body: { devices: [] } as unknown };
const realFetch = globalThis.fetch;
jest.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
	const url = String(input);
	if (!url.startsWith("https://api.tailscale.com/")) {
		otherRequests.push([url, init]);
		return realFetch(input, init);
	}
	tailscaleCalls.push([url, init]);
	return new Response(JSON.stringify(tailscaleAnswer.body), { status: tailscaleAnswer.status });
});

const devices = [
	{ name: "mini.tail1.ts.net", os: "linux", connectedToControl: true },
	{ name: "box.tail1.ts.net", os: "macOS", connectedToControl: true },
	{ name: "phone.tail1.ts.net", os: "iOS", connectedToControl: true },
	{ name: "nas.tail1.ts.net", os: "linux", connectedToControl: true },
];

/** Every string the rendered tree shows, props included. */
function renderedText(): string {
	const out: string[] = [];
	const walk = (node: unknown) => {
		if (typeof node === "string") out.push(node);
		else if (Array.isArray(node)) node.forEach(walk);
		else if (node !== null && typeof node === "object") {
			const { props, children } = node as { props?: Record<string, unknown>; children?: unknown };
			for (const value of Object.values(props ?? {}))
				if (typeof value === "string") out.push(value);
			walk(children);
		}
	};
	walk(screen.toJSON());
	return out.join("\n");
}

async function settingsPage() {
	return within(await screen.findByTestId("tailscale-settings-content"));
}

/** Everything the app wrote with console or AsyncStorage during a test. */
const written: string[] = [];

beforeEach(async () => {
	keychain().clear();
	tailscaleCalls.length = 0;
	otherRequests.length = 0;
	tailscaleAnswer = { status: 200, body: { devices } };
	written.length = 0;
	await AsyncStorage.clear();
	jest.mocked(AsyncStorage.setItem).mockClear();
	for (const method of ["log", "info", "warn", "error", "debug"] as const) {
		jest.spyOn(console, method).mockImplementation((...args: unknown[]) => {
			written.push(args.map(String).join(" "));
		});
	}
});

afterEach(async () => {
	for (const call of jest.mocked(AsyncStorage.setItem).mock.calls) written.push(call.join(" "));
	await act(async () => Uniwind.setTheme("light"));
	jest.restoreAllMocks();
	jest.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
		const url = String(input);
		if (!url.startsWith("https://api.tailscale.com/")) {
			otherRequests.push([url, init]);
			return realFetch(input, init);
		}
		tailscaleCalls.push([url, init]);
		return new Response(JSON.stringify(tailscaleAnswer.body), { status: tailscaleAnswer.status });
	});
});

describe.each(["light", "dark"] as const)("Settings, Tailscale (%s)", (theme) => {
	beforeEach(async () => {
		await act(() => Uniwind.setTheme(theme));
	});

	it("is a category on the Settings list that says Not connected", async () => {
		await renderRouter(APP_ROUTES, { initialUrl: "/settings" });
		const row = await screen.findByRole("button", { name: "Tailscale, Not connected" });
		await fireEvent.press(row);
		expect(await (await settingsPage()).findByText(/Add a Tailscale API key/)).toBeOnTheScreen();
		expect(screen).toHavePathname("/settings/tailscale");
	});

	it("refuses something that is not an API access token without asking Tailscale", async () => {
		await renderRouter(APP_ROUTES, { initialUrl: "/settings/tailscale" });
		const page = await settingsPage();
		await fireEvent.changeText(
			await page.findByLabelText("Tailscale API key"),
			"tskey-auth-kExAmPlE1CNTRL-0123456789",
		);
		await fireEvent.press(page.getByRole("button", { name: "Save key" }));
		expect(await page.findByText(/not a Tailscale API access token/)).toBeOnTheScreen();
		expect(tailscaleCalls).toEqual([]);
		expect(keychain().size).toBe(0);
	});

	it("does not keep a key Tailscale rejects", async () => {
		tailscaleAnswer = { status: 401, body: { message: `invalid token ${KEY}` } };
		await renderRouter(APP_ROUTES, { initialUrl: "/settings/tailscale" });
		const page = await settingsPage();
		await fireEvent.changeText(await page.findByLabelText("Tailscale API key"), KEY);
		await fireEvent.press(page.getByRole("button", { name: "Save key" }));
		expect(await page.findByText(/Tailscale did not accept this key/)).toBeOnTheScreen();
		expect(keychain().size).toBe(0);
		expect(
			renderedText()
				.split("\n")
				.filter((text) => text.includes(KEY)),
		).toEqual([KEY]);
	});

	it("saves a key Tailscale accepts in the keychain only, and shows only its last four characters", async () => {
		await renderRouter(APP_ROUTES, { initialUrl: "/settings/tailscale" });
		const page = await settingsPage();
		const field = await page.findByLabelText("Tailscale API key");
		expect(field.props).toMatchObject({
			secureTextEntry: true,
			autoCorrect: false,
			autoCapitalize: "none",
		});
		await fireEvent.changeText(field, ` ${KEY} `);
		await fireEvent.press(page.getByRole("button", { name: "Show the key" }));
		expect((await page.findByLabelText("Tailscale API key")).props.secureTextEntry).toBe(false);
		await fireEvent.press(page.getByRole("button", { name: "Save key" }));
		expect(await page.findByText("Connected")).toBeOnTheScreen();
		expect(page.getByText("Ends in CRET")).toBeOnTheScreen();
		expect(page.getByText("4")).toBeOnTheScreen();
		expect(keychain().get(KEYCHAIN_ITEM)).toBe(KEY);
		expect(renderedText()).not.toContain(KEY);

		await act(() => router.navigate("/settings"));
		expect(await screen.findByRole("button", { name: "Tailscale, Connected" })).toBeOnTheScreen();
		await act(() => router.push("/settings/about"));
		const about = within(await screen.findByTestId("about-content"));
		expect(about.queryByText(/tskey|CRET|Tailscale|tailnet/i)).toBeNull();
		expect(renderedText()).not.toContain(KEY);

		// The key went to api.tailscale.com in a header and nowhere else.
		expect(tailscaleCalls.length).toBeGreaterThan(0);
		for (const [url] of tailscaleCalls) expect(url).not.toContain(KEY);
		for (const [url, init] of otherRequests)
			expect(`${url} ${JSON.stringify(init ?? {})}`).not.toContain(KEY);
	});

	it("removes the key after the reader confirms", async () => {
		keychain().set(KEYCHAIN_ITEM, KEY);
		jest.spyOn(Alert, "alert").mockImplementation((_title, _message, buttons) => {
			buttons?.find((button) => button.text === "Remove")?.onPress?.();
		});
		await renderRouter(APP_ROUTES, { initialUrl: "/settings/tailscale" });
		const page = await settingsPage();
		await fireEvent.press(await page.findByRole("button", { name: "Remove key" }));
		expect(await (await settingsPage()).findByText(/Add a Tailscale API key/)).toBeOnTheScreen();
		expect(keychain().size).toBe(0);
	});

	it("says when Tailscale rejects the saved key, an expired one included", async () => {
		keychain().set(KEYCHAIN_ITEM, KEY);
		tailscaleAnswer = { status: 401, body: { message: "API token expired" } };
		await renderRouter(APP_ROUTES, { initialUrl: "/settings/tailscale" });
		const page = await settingsPage();
		expect(await page.findByText("Key rejected")).toBeOnTheScreen();
		expect(page.getByText(/Tailscale rejected the saved key/)).toBeOnTheScreen();
		expect(renderedText()).not.toContain("API token expired");
	});
});

describe("the Tailscale API key", () => {
	it("is never logged or written to AsyncStorage", async () => {
		await renderRouter(APP_ROUTES, { initialUrl: "/settings/tailscale" });
		const page = await settingsPage();
		await fireEvent.changeText(await page.findByLabelText("Tailscale API key"), KEY);
		await fireEvent.press(page.getByRole("button", { name: "Save key" }));
		expect(await page.findByText("Connected")).toBeOnTheScreen();
		await act(() => router.navigate("/servers/add"));
		await screen.findByTestId("add-server-content");
		for (const call of jest.mocked(AsyncStorage.setItem).mock.calls) written.push(call.join(" "));
		expect(written.filter((line) => line.includes(KEY))).toEqual([]);
		const stored = await AsyncStorage.multiGet(await AsyncStorage.getAllKeys());
		expect(JSON.stringify(stored)).not.toContain(KEY);
	});
});
