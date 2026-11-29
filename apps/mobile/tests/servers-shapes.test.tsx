import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, fireEvent, renderRouter, screen } from "expo-router/testing-library";
import { Uniwind } from "uniwind";
import { APP_ROUTES } from "./app-routes";
import { loadCompiledStylesheet, resolveTheme } from "./stylesheet/analyze.js";
import type { ProbeResult } from "../src/servers/connection";
import { SERVERS_KEY } from "../src/servers/store";

jest.mock("expo-constants", () => ({
	__esModule: true,
	ExecutionEnvironment:
		jest.requireActual<typeof import("expo-constants")>("expo-constants").ExecutionEnvironment,
	default: { expoConfig: jest.requireActual<{ default: unknown }>("../app.config").default },
}));

const ID = "5b0c7a4e-2f1d-4c8b-9a3e-6d2f1b0c7a4e";
const LAN = "http://mdxserve-5b0c7a4e.local:4040";

const mockAnswers = new Map<string, ProbeResult>();
jest.mock("../src/servers/probe", () => ({
	createProbe: () => async (origin: string) =>
		mockAnswers.get(origin) ?? { kind: "failed", cause: "could not connect" },
}));

/**
 * The Bonjour browser of Add a server. A new module object each test: the app shares one
 * browse per module object between screens, which must not carry into the next test.
 */
const mockBrowser = {
	listeners: new Map<string, (event: unknown) => void>(),
	native: undefined as unknown,
};
function newBrowser() {
	mockBrowser.listeners = new Map();
	mockBrowser.native = {
		start: () => {},
		stop: () => {},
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

const sheet = loadCompiledStylesheet();

/** What an element's classes resolve to in the compiled stylesheet. */
function resolved(element: { props: { className?: string } }, theme: string) {
	const { classes } = resolveTheme(sheet, theme);
	const names = (element.props.className ?? "").split(/\s+/).filter(Boolean);
	return Object.assign({}, ...names.map((name) => classes[name] ?? {})) as Record<string, unknown>;
}

/** The app's one rule: a button is a pill, 50 points tall for a screen's action, 44 in a row. */
function expectPill(element: { props: { className?: string } }, theme: string, height: 50 | 44) {
	const style = resolved(element, theme);
	expect(style.minHeight).toBe(height);
	expect(Number(style.borderRadius)).toBeGreaterThanOrEqual(height / 2);
}

/** A field's rounding and height, the same on every screen. */
function fieldShape(element: { props: { className?: string } }, theme: string) {
	const style = resolved(element, theme);
	return { radius: style.borderRadius, minHeight: style.minHeight, border: style.borderColor };
}

async function seed() {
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
}

beforeEach(async () => {
	mockAnswers.clear();
	newBrowser();
	(globalThis as { mdxserveSecureStore?: Map<string, string> }).mdxserveSecureStore?.clear();
	await AsyncStorage.clear();
});

afterEach(async () => {
	await act(async () => Uniwind.setTheme("light"));
});

describe.each(["light", "dark"] as const)("buttons and fields have one shape (%s)", (theme) => {
	beforeEach(async () => {
		await act(async () => Uniwind.setTheme(theme));
	});

	const shapes: Array<ReturnType<typeof fieldShape>> = [];

	it("Add by address: a rounded field and a full-width Add pill", async () => {
		await renderRouter(APP_ROUTES, { initialUrl: "/servers/add-address" });
		const field = await screen.findByLabelText("Server address");
		shapes.push(fieldShape(field, theme));
		await fireEvent.changeText(field, "http://192.168.1.10:4040");
		expectPill(await screen.findByRole("button", { name: "Add" }), theme, 50);
	});

	it("a server's details: rounded fields and a Remove server pill", async () => {
		await seed();
		await renderRouter(APP_ROUTES, { initialUrl: `/servers/${ID}` });
		shapes.push(fieldShape(await screen.findByLabelText("Name for this server"), theme));
		shapes.push(fieldShape(screen.getByLabelText(`Address ${LAN}`), theme));
		expectPill(screen.getByRole("button", { name: "Remove box" }), theme, 50);
	});

	it("Settings, Tailscale: a rounded key field and a Save key pill", async () => {
		await renderRouter(APP_ROUTES, { initialUrl: "/settings/tailscale" });
		shapes.push(fieldShape(await screen.findByLabelText("Tailscale API key"), theme));
		expectPill(screen.getByRole("button", { name: "Save key" }), theme, 50);
	});

	it("Add a server, as approved: the Add pill in a found row", async () => {
		mockAnswers.set(LAN, {
			kind: "ok",
			info: {
				id: ID,
				name: "Studio iMac",
				version: "0.7.0",
				permissions: "full",
				mermaidVersion: "10.9.8",
				treeSchemaVersion: 1,
				tailnetUrls: [],
				auth: "none",
			},
		});
		await renderRouter(APP_ROUTES, { initialUrl: "/servers/add" });
		await act(async () =>
			mockBrowser.listeners.get("onServices")?.({
				services: JSON.stringify([{ name: "studio", txt: { v: "1", id: ID, lan: LAN } }]),
			}),
		);
		// renderRouter runs the timers by hand: let the found server's check answer.
		for (let round = 0; round < 5; round += 1) {
			await act(async () => {
				jest.advanceTimersByTime(50);
			});
		}
		expectPill(await screen.findByRole("button", { name: "Add Studio iMac" }), theme, 44);
	});

	it("gives every field the same rounding, height and border, as round as the cards", () => {
		const { classes } = resolveTheme(sheet, theme);
		expect(shapes).toHaveLength(4);
		for (const shape of shapes) expect(shape).toEqual(shapes[0]);
		expect(shapes[0].minHeight).toBe(48);
		expect(shapes[0].radius).toBe(classes["rounded-xl"].borderRadius);
		expect(Number(shapes[0].radius)).toBeGreaterThanOrEqual(14);
	});
});
