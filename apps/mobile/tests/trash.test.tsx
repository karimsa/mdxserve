import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { QueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { act, fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";
import { Alert, type AlertButton } from "react-native";
import { Uniwind } from "uniwind";
import type { ServerInfo } from "@mdxserve/shared/server-info";
import type { ProbeResult } from "../src/servers/connection";
import { SERVERS_KEY, type SavedServer } from "../src/servers/store";
import { APP_ROUTES } from "./app-routes";

jest.mock("expo-constants", () => ({
	__esModule: true,
	default: { expoConfig: jest.requireActual<{ default: unknown }>("../app.config").default },
}));

const STUDIO = "5b0c7a4e-2f1d-4c8b-9a3e-6d2f1b0c7a4e";
const STUDIO_URL = "https://studio.tail1.ts.net";
const NOTES = "/Users/me/notes";
const FOLDER_URL = `/s/${STUDIO}/browse/Users/me/notes`;

type Permissions = "full" | "restricted";

function info(permissions: Permissions): ServerInfo {
	return {
		id: STUDIO,
		name: "Studio",
		version: "0.7.0",
		permissions,
		mermaidVersion: "10.9.8",
		treeSchemaVersion: 1,
		tailnetUrls: [],
	};
}

function known(permissions: Permissions): SavedServer {
	return {
		id: STUDIO,
		name: "Studio",
		version: "0.7.0",
		permissions,
		treeSchemaVersion: 1,
		addedAt: "2026-11-27T12:00:00.000Z",
		addresses: [{ url: STUDIO_URL, source: "manual" }],
	};
}

interface Entry {
	name: string;
	isDir: boolean;
	isDoc: boolean;
	title?: string;
}

/** The files on the server, by path; a trash takes one out. */
const mockFiles = new Map<string, Entry>();
let mockProbe: ProbeResult = { kind: "ok", info: info("full") };
/** What the next `moveDocsToTrash` does instead of trashing, when set. */
let mockTrashAnswer: (() => Promise<unknown>) | null = null;
const mockTrashCalls: unknown[] = [];

function mockTrpcError(message: string, code: string) {
	return Object.assign(new Error(message), { name: "TRPCClientError", data: { code } });
}

jest.mock("../src/servers/probe", () => ({
	createProbe: () => async () => mockProbe,
}));

jest.mock("@mdxserve/client/api", () => ({
	createApiClient: () => ({
		listRoots: { query: async () => ({ roots: [{ name: "notes", dir: "/Users/me/notes" }] }) },
		getFolderListing: {
			query: async ({ path }: { path: string }) => ({
				path,
				rootName: "notes",
				rootDir: "/Users/me/notes",
				entries: [...mockFiles.entries()]
					.filter(([filePath]) => filePath.startsWith(`${path}/`))
					.map(([, entry]) => entry),
			}),
		},
		getDocument: {
			query: async ({ path }: { path: string }) => {
				if (!mockFiles.has(path)) throw mockTrpcError("Not found", "NOT_FOUND");
				return {
					version: "v1",
					document: {
						schemaVersion: 1,
						metadata: { openGraph: [] },
						toc: [],
						children: [
							{
								type: "section",
								id: "title",
								level: 1,
								heading: [{ type: "text", value: `Read ${path}` }],
								children: [],
							},
						],
					},
				};
			},
		},
		getDocComments: { query: async () => ({ threads: [], diagnostics: [] }) },
		moveDocsToTrash: {
			mutate: async (input: { paths: string[] }) => {
				mockTrashCalls.push(input);
				if (mockTrashAnswer) return mockTrashAnswer();
				for (const path of input.paths) mockFiles.delete(path);
				return { deleted: input.paths, failed: [] };
			},
		},
	}),
}));

const alerts: Array<{ title: string; message?: string; buttons?: AlertButton[] }> = [];

function seedFolder(permissions: Permissions) {
	mockProbe = { kind: "ok", info: info(permissions) };
	mockFiles.set(`${NOTES}/plans`, { name: "plans", isDir: true, isDoc: false });
	mockFiles.set(`${NOTES}/q4.md`, { name: "q4.md", isDir: false, isDoc: true, title: "Fourth" });
	mockFiles.set(`${NOTES}/photo.png`, { name: "photo.png", isDir: false, isDoc: false });
	return AsyncStorage.setItem(SERVERS_KEY, JSON.stringify({ servers: [known(permissions)] }));
}

function trashActions(label: string) {
	return screen.getByLabelText(label).props.accessibilityActions as
		Array<{ name: string; label: string }> | undefined;
}

/** Chooses "Move to Trash" for `label`'s row, as VoiceOver's custom action does. */
async function chooseTrash(label: string) {
	await act(async () => {
		fireEvent(screen.getByLabelText(label), "accessibilityAction", {
			nativeEvent: { actionName: "trash" },
		});
	});
}

/** Presses `text` in the last alert shown. */
async function pressAlertButton(text: string) {
	const button = alerts.at(-1)?.buttons?.find((candidate) => candidate.text === text);
	expect(button).toBeDefined();
	await act(async () => {
		button?.onPress?.();
	});
}

beforeEach(async () => {
	mockFiles.clear();
	mockTrashCalls.length = 0;
	mockTrashAnswer = null;
	alerts.length = 0;
	await AsyncStorage.clear();
	jest.spyOn(Alert, "alert").mockImplementation((title, message, buttons) => {
		alerts.push({ title: title ?? "", message: message ?? undefined, buttons });
	});
});

afterEach(async () => {
	jest.restoreAllMocks();
	await act(() => Uniwind.setTheme("light"));
});

describe.each(["light", "dark"] as const)("moving a document to the Trash (%s)", (theme) => {
	beforeEach(async () => {
		await act(() => Uniwind.setTheme(theme));
	});

	it("offers it on documents only, in the row's context menu and as a VoiceOver action (T1, T2)", async () => {
		await seedFolder("full");
		await renderRouter(APP_ROUTES, { initialUrl: FOLDER_URL });
		await screen.findByLabelText("Document Fourth");

		expect(trashActions("Document Fourth")).toEqual([{ name: "trash", label: "Move to Trash" }]);
		expect(trashActions("Folder plans")).toBeUndefined();
		expect(screen.getByLabelText("photo.png").props.accessibilityActions).toBeUndefined();
		const items = screen.getAllByTestId("link-menu-action");
		expect(items.map((item) => [item.props.accessibilityLabel, item.props.destructive])).toEqual([
			["Move to Trash", true],
		]);
	});

	it("offers nothing on a restricted server (T2)", async () => {
		await seedFolder("restricted");
		await renderRouter(APP_ROUTES, { initialUrl: FOLDER_URL });
		await screen.findByLabelText("Document Fourth");

		expect(trashActions("Document Fourth")).toBeUndefined();
		expect(screen.queryAllByTestId("link-menu-action")).toEqual([]);
	});

	it("asks first, and Cancel changes nothing (T3)", async () => {
		await seedFolder("full");
		await renderRouter(APP_ROUTES, { initialUrl: FOLDER_URL });
		await screen.findByLabelText("Document Fourth");

		await act(async () => {
			fireEvent(screen.getByTestId("link-menu-action"), "selected");
		});
		expect(alerts).toHaveLength(1);
		expect(alerts[0].title).toBe("Move “Fourth” to the Trash?");
		expect(alerts[0].message).toBe(
			"It’ll be moved to the system Trash on Studio — this can be undone from there.",
		);
		expect(alerts[0].buttons?.map((button) => [button.text, button.style])).toEqual([
			["Cancel", "cancel"],
			["Move to Trash", "destructive"],
		]);
		await pressAlertButton("Cancel");
		expect(mockTrashCalls).toEqual([]);
		expect(screen.getByLabelText("Document Fourth")).toBeOnTheScreen();
	});

	it("trashes the one document, and its row leaves the listing (T3, T5)", async () => {
		await seedFolder("full");
		const invalidated = jest.spyOn(QueryClient.prototype, "invalidateQueries");
		await renderRouter(APP_ROUTES, { initialUrl: FOLDER_URL });
		await screen.findByLabelText("Document Fourth");

		await chooseTrash("Document Fourth");
		await pressAlertButton("Move to Trash");
		expect(mockTrashCalls).toEqual([{ paths: [`${NOTES}/q4.md`] }]);
		await waitFor(() => expect(screen.queryByLabelText("Document Fourth")).toBeNull());
		expect(screen.getByLabelText("Folder plans")).toBeOnTheScreen();
		const keys = invalidated.mock.calls.map(([filters]) => filters?.queryKey);
		expect(keys).toContainEqual([STUDIO, "searchDocs"]);
		expect(keys).toContainEqual([STUDIO, "getDocument", { path: `${NOTES}/q4.md` }]);
		expect(alerts).toHaveLength(1);
	});

	it("dims the row and offers no second trash while one is on its way (T4)", async () => {
		await seedFolder("full");
		let answer: (value: unknown) => void = () => {};
		mockTrashAnswer = () =>
			new Promise((resolve) => {
				answer = resolve;
			});
		await renderRouter(APP_ROUTES, { initialUrl: FOLDER_URL });
		await screen.findByLabelText("Document Fourth");

		await chooseTrash("Document Fourth");
		await pressAlertButton("Move to Trash");
		const row = screen.getByLabelText("Document Fourth");
		expect(row.props.accessibilityState).toMatchObject({ busy: true });
		expect(trashActions("Document Fourth")).toBeUndefined();
		expect(screen.getByTestId("link-menu-action").props.disabled).toBe(true);

		await act(async () =>
			answer({ deleted: [], failed: [{ path: `${NOTES}/q4.md`, error: "EPERM" }] }),
		);
		expect(trashActions("Document Fourth")).toHaveLength(1);
	});

	it("keeps the row and says why when the server could not trash it (T6)", async () => {
		await seedFolder("full");
		mockTrashAnswer = async () => ({
			deleted: [],
			failed: [{ path: `${NOTES}/q4.md`, error: "Operation not permitted" }],
		});
		await renderRouter(APP_ROUTES, { initialUrl: FOLDER_URL });
		await screen.findByLabelText("Document Fourth");

		await chooseTrash("Document Fourth");
		await pressAlertButton("Move to Trash");
		await waitFor(() => expect(alerts).toHaveLength(2));
		expect(alerts[1]).toMatchObject({
			title: "“Fourth” was not moved to the Trash",
			message: "Operation not permitted",
		});
		expect(screen.getByLabelText("Document Fourth")).toBeOnTheScreen();
	});

	it("says a document already gone is no longer on the server, and reads the listing again (T6, T7)", async () => {
		await seedFolder("full");
		mockTrashAnswer = async () => {
			mockFiles.delete(`${NOTES}/q4.md`);
			return { deleted: [], failed: [{ path: `${NOTES}/q4.md`, error: "Not found" }] };
		};
		await renderRouter(APP_ROUTES, { initialUrl: FOLDER_URL });
		await screen.findByLabelText("Document Fourth");

		await chooseTrash("Document Fourth");
		await pressAlertButton("Move to Trash");
		await waitFor(() => expect(alerts).toHaveLength(2));
		expect(alerts[1].message).toBe("It is no longer on the server.");
		await waitFor(() => expect(screen.queryByLabelText("Document Fourth")).toBeNull());
	});

	it("keeps the row, says why and checks the connection again on a FORBIDDEN (T6, T7)", async () => {
		await seedFolder("full");
		mockTrashAnswer = async () => {
			mockProbe = { kind: "ok", info: info("restricted") };
			throw mockTrpcError("Mutations are disabled in restricted mode", "FORBIDDEN");
		};
		await renderRouter(APP_ROUTES, { initialUrl: FOLDER_URL });
		await screen.findByLabelText("Document Fourth");

		await chooseTrash("Document Fourth");
		await pressAlertButton("Move to Trash");
		await waitFor(() => expect(alerts).toHaveLength(2));
		expect(alerts[1].message).toBe("Mutations are disabled in restricted mode");
		expect(screen.getByLabelText("Document Fourth")).toBeOnTheScreen();
		// The check again finds the server restricted, so the action is gone.
		await waitFor(() => expect(trashActions("Document Fourth")).toBeUndefined());
	});

	it("shows an open document screen of the trashed file as not on the server (T8)", async () => {
		await seedFolder("full");
		await renderRouter(APP_ROUTES, { initialUrl: `/s/${STUDIO}/doc/Users/me/notes/q4.md` });
		expect(await screen.findByRole("heading", { name: `Read ${NOTES}/q4.md` })).toBeOnTheScreen();
		await act(async () => router.push(FOLDER_URL));
		await screen.findByLabelText("Document Fourth");

		await chooseTrash("Document Fourth");
		await pressAlertButton("Move to Trash");
		await waitFor(() => expect(screen.queryByLabelText("Document Fourth")).toBeNull());
		await act(async () => router.back());
		expect(
			await screen.findByText(
				"This document is not on the server, or the server will not show it.",
			),
		).toBeOnTheScreen();
	});
});
