import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { QueryClient } from "@tanstack/react-query";
import { act, renderRouter, screen } from "expo-router/testing-library";
import { router, Slot, useGlobalSearchParams } from "expo-router";
import { Alert, AppState, Text } from "react-native";
import { useReportUnsavedComment } from "../src/comments/unsaved";
import { closeLiveUpdates, liveUpdatesFor } from "../src/servers/live-update";
import { answerOpenRequest, useOpenRequests } from "../src/servers/open-request";
import type { SavedServer } from "../src/servers/store";

type OpenHandler = (path: string) => Promise<"opened" | "asked">;

/** What each socket opened was given, so a test can play the server and the app's foreground. */
const mockSockets: Array<{
	options: { isFocused?: () => boolean };
	onOpen: OpenHandler | null;
	focusReports: number;
}> = [];

jest.mock("@mdxserve/client/live-update", () => ({
	createLiveUpdates: (_origin: string, options: { isFocused?: () => boolean }) => {
		const socket = { options, onOpen: null as OpenHandler | null, focusReports: 0 };
		mockSockets.push(socket);
		return {
			joinDocument() {},
			leaveDocument() {},
			onDocChanged: () => () => {},
			onListingChanged: () => () => {},
			onRootsChanged: () => () => {},
			onOpenRequest(handler: OpenHandler) {
				socket.onOpen = handler;
				return () => {
					socket.onOpen = null;
				};
			},
			reportFocus() {
				socket.focusReports += 1;
			},
			close() {},
		};
	},
}));

/** The module listens to AppState once, when its first socket opens: keep what it registered. */
const foregroundListeners: Array<(state: string) => void> = [];
jest.spyOn(AppState, "addEventListener").mockImplementation(((
	_type: string,
	listener: (state: string) => void,
) => {
	foregroundListeners.push(listener);
	return { remove() {} };
}) as never);

function server(id: string): SavedServer {
	return {
		id,
		name: id,
		version: "0.0.0",
		permissions: "full",
		treeSchemaVersion: 1,
		addedAt: "2026-11-28T00:00:00.000Z",
		addresses: [],
	};
}

function Doc() {
	const { serverId, path } = useGlobalSearchParams<{ serverId: string; path: string[] }>();
	return <Text testID="doc">{`${serverId}:${[path].flat().join("/")}`}</Text>;
}

function Settings() {
	return <Text testID="settings">Settings</Text>;
}

/** A comment being written, as a document reports it. */
function Drafting() {
	useReportUnsavedComment(true);
	return null;
}

/** The root layout's part: it installs the handler the sockets call. */
function Root() {
	useOpenRequests();
	return <Slot />;
}

const ROUTES = {
	_layout: Root,
	"(tabs)/settings/index": Settings,
	"(tabs)/(library)/s/[serverId]/doc/[...path]": Doc,
};

describe("answering an open request", () => {
	beforeEach(() => {
		mockSockets.length = 0;
	});
	afterEach(() => {
		jest.clearAllMocks();
	});

	it("switches to the server that asked and shows its document, from Settings", async () => {
		await renderRouter(ROUTES, { initialUrl: "/settings" });
		expect(screen.getByTestId("settings")).toBeTruthy();
		const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
		liveUpdatesFor(server("studio-open"), "https://studio.example", new QueryClient());
		let answer: unknown;
		await act(async () => {
			answer = await mockSockets[0]?.onOpen?.("/srv/notes/plan.md");
		});
		expect(answer).toBe("opened");
		expect(screen.getByTestId("doc").props.children).toBe("studio-open:srv/notes/plan.md");
		expect(alert).not.toHaveBeenCalled();
		closeLiveUpdates("studio-open");
	});

	it("shows the document of the server whose socket received it, over another server's", async () => {
		await renderRouter(ROUTES, { initialUrl: "/s/laptop-open/doc/srv/a.md" });
		liveUpdatesFor(server("laptop-open"), "https://laptop.example", new QueryClient());
		liveUpdatesFor(server("attic-open"), "https://attic.example", new QueryClient());
		await act(async () => {
			await mockSockets[1]?.onOpen?.("/srv/b.md");
		});
		expect(screen.getByTestId("doc").props.children).toBe("attic-open:srv/b.md");
		closeLiveUpdates("laptop-open");
		closeLiveUpdates("attic-open");
	});

	it("asks the reader and moves nothing while a comment is being written", async () => {
		await renderRouter(
			{ ...ROUTES, "(tabs)/draft": Drafting, "(tabs)/settings/index": Settings },
			{ initialUrl: "/draft" },
		);
		const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
		const push = jest.spyOn(router, "push");
		await expect(answerOpenRequest("studio", "/srv/notes/plan.md")).resolves.toBe("asked");
		expect(push).not.toHaveBeenCalled();
		expect(alert).toHaveBeenCalledTimes(1);
		const [title, , buttons] = alert.mock.calls[0] as unknown as [
			string,
			unknown,
			Array<{ text: string; onPress?: () => void }>,
		];
		expect(title).toBe("Open plan.md?");
		expect(buttons.map((button) => button.text)).toEqual(["Not now", "Open"]);
		await act(async () => buttons[1]?.onPress?.());
		expect(screen.getByTestId("doc").props.children).toBe("studio:srv/notes/plan.md");
	});

	it("leaves everything as it is on Not now", async () => {
		await renderRouter({ ...ROUTES, "(tabs)/draft": Drafting }, { initialUrl: "/draft" });
		const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
		const push = jest.spyOn(router, "push");
		await answerOpenRequest("studio", "/srv/plan.md");
		const buttons = alert.mock.calls[0]?.[2] as Array<{ text: string; onPress?: () => void }>;
		buttons[0]?.onPress?.();
		expect(push).not.toHaveBeenCalled();
	});
});

describe("the live update socket's focus", () => {
	beforeEach(() => {
		mockSockets.length = 0;
	});

	it("says whether the app is in front on each connect, and reports focus when it returns", () => {
		liveUpdatesFor(server("focus-a"), "https://a.example", new QueryClient());
		liveUpdatesFor(server("focus-b"), "https://b.example", new QueryClient());
		expect(mockSockets).toHaveLength(2);
		expect(foregroundListeners).toHaveLength(1);
		const mutable = AppState as { currentState: unknown };
		mutable.currentState = "background";
		expect(mockSockets[0]?.options.isFocused?.()).toBe(false);
		mutable.currentState = "active";
		expect(mockSockets[0]?.options.isFocused?.()).toBe(true);
		foregroundListeners[0]?.("background");
		expect(mockSockets.map((socket) => socket.focusReports)).toEqual([0, 0]);
		foregroundListeners[0]?.("active");
		expect(mockSockets.map((socket) => socket.focusReports)).toEqual([1, 1]);
		closeLiveUpdates("focus-a");
		closeLiveUpdates("focus-b");
	});
});
