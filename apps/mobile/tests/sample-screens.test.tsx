import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, fireEvent, renderRouter, screen, waitFor, within } from "expo-router/testing-library";
import { router } from "expo-router";
import { Alert, type AlertButton } from "react-native";
import { Uniwind } from "uniwind";
import { forgetSampleChanges } from "../src/sample-server/controller";
import { SAMPLE_ORIGIN, SAMPLE_SERVER_ID } from "../src/sample-server/identity";
import { sampleServerInfo } from "../src/sample-server/lifecycle";
import { addServer, SERVERS_KEY } from "../src/servers/store";
import { APP_ROUTES } from "./app-routes";
import { inUnfoldedLandscape } from "./unfolded-landscape";

jest.mock("expo-constants", () => ({
	__esModule: true,
	default: { expoConfig: jest.requireActual<{ default: unknown }>("../app.config").default },
}));

const START_URL = `/s/${SAMPLE_SERVER_ID}/doc/sample/Examples/00-start-here.md`;
const FOLDER_URL = `/s/${SAMPLE_SERVER_ID}/browse/sample/Examples`;
const OVERLAY_KEY = "mdxserve:sample:v1";

const alerts: Array<{ title: string; message?: string; buttons?: AlertButton[] }> = [];

async function pressAlertButton(text: string) {
	const button = alerts.at(-1)?.buttons?.find((candidate) => candidate.text === text);
	expect(button).toBeDefined();
	await act(async () => {
		button?.onPress?.();
	});
}

/** Wait until `check` passes, as the app writes in the background. */
async function until(check: () => Promise<void> | void): Promise<void> {
	const deadline = Date.now() + 3000;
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

/** The `[...]Hosts` of the rendered tree whose type is `name`. */
function allHosts(
	node: unknown,
	name: string,
	found: Array<{ props: Record<string, unknown> }> = [],
) {
	if (Array.isArray(node)) {
		for (const child of node) allHosts(child, name, found);
		return found;
	}
	if (node === null || typeof node !== "object") return found;
	const element = node as { type?: string; props?: Record<string, unknown>; children?: unknown };
	if (element.type === name && element.props) found.push({ props: element.props });
	allHosts(element.children, name, found);
	return found;
}

function commentsItem() {
	return allHosts(screen.toJSON(), "RNSScreenStackHeaderConfig")
		.flatMap(
			(header) => (header.props.headerRightBarButtonItems ?? []) as Array<Record<string, any>>,
		)
		.find((item) => String(item.accessibilityLabel ?? "").startsWith("Comments"));
}

async function storedOverlay(): Promise<string> {
	return (await AsyncStorage.getItem(OVERLAY_KEY)) ?? "";
}

beforeEach(async () => {
	alerts.length = 0;
	jest.spyOn(Alert, "alert").mockImplementation((title, message, buttons) => {
		alerts.push({ title: title ?? "", message: message ?? undefined, buttons });
	});
	await forgetSampleChanges();
	await AsyncStorage.clear();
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

afterEach(async () => {
	jest.restoreAllMocks();
	await act(() => Uniwind.setTheme("light"));
});

// The comments are a column beside the document here, as on an unfolded Duo in landscape.
inUnfoldedLandscape();

describe.each(["light", "dark"] as const)(
	"changing the sample server on this phone (%s)",
	(theme) => {
		beforeEach(async () => {
			await act(() => Uniwind.setTheme(theme));
		});

		it("ticks a box in Start here, and keeps it (U16, U18)", async () => {
			await renderRouter(APP_ROUTES, { initialUrl: START_URL });
			await screen.findByRole("heading", { name: "Start here" });
			const box = () => screen.getAllByRole("checkbox")[1];
			await waitFor(() => expect(box().props.accessibilityState?.disabled).not.toBe(true));
			await fireEvent.press(box());
			await until(async () => expect(await storedOverlay()).toContain('"checked":true'));
			await until(() => expect(box().props.accessibilityState?.checked).toBe(true));
			expect(alerts).toEqual([]);
		});

		it("replies to the seeded thread from the comments panel (U12)", async () => {
			await renderRouter(APP_ROUTES, { initialUrl: START_URL });
			await screen.findByRole("heading", { name: "Start here" });
			await waitFor(() => expect(commentsItem()).toBeDefined());
			await act(async () => commentsItem()!.onPress());
			await screen.findByTestId("comments-panel");
			await fireEvent.press(screen.getByLabelText("Show in the document: sample server"));
			await fireEvent.changeText(screen.getByLabelText("Reply"), "Replied on the phone");
			await fireEvent.press(screen.getByRole("button", { name: "Send reply" }));
			expect(await screen.findByText("Replied on the phone")).toBeOnTheScreen();
			await until(async () => expect(await storedOverlay()).toContain("Replied on the phone"));
		});

		it("starts fresh when removed and added again, cached reads included (U21)", async () => {
			await renderRouter(APP_ROUTES, { initialUrl: START_URL });
			await screen.findByRole("heading", { name: "Start here" });
			const box = () => screen.getAllByRole("checkbox")[1];
			await waitFor(() => expect(box().props.accessibilityState?.disabled).not.toBe(true));
			await fireEvent.press(box());
			await until(() => expect(box().props.accessibilityState?.checked).toBe(true));
			await act(async () => router.navigate(`/servers/${SAMPLE_SERVER_ID}`));
			await fireEvent.press(await screen.findByLabelText("Remove Sample server"));
			await pressAlertButton("Remove");
			await until(async () => expect(await AsyncStorage.getItem(OVERLAY_KEY)).toBeNull());
			await act(async () => router.navigate("/servers/add"));
			await fireEvent.press(await screen.findByLabelText("Add Sample server"));
			await act(async () => router.navigate(START_URL));
			await screen.findByRole("heading", { name: "Start here" });
			await until(() => expect(box().props.accessibilityState?.checked).toBe(false));
		});

		it("deletes a document, saying Reset brings it back (U17)", async () => {
			await renderRouter(APP_ROUTES, { initialUrl: FOLDER_URL });
			await screen.findByLabelText("Document Markdown tour");
			await act(async () => {
				fireEvent(screen.getByLabelText("Document Markdown tour"), "accessibilityAction", {
					nativeEvent: { actionName: "trash" },
				});
			});
			expect(alerts.at(-1)).toMatchObject({
				title: "Delete “Markdown tour”?",
				message: "It is removed from the sample server. Reset the sample server to bring it back.",
			});
			await pressAlertButton("Delete");
			await waitFor(() => expect(screen.queryByLabelText("Document Markdown tour")).toBeNull());
			await until(async () => expect(await storedOverlay()).toContain("01-markdown.md"));
		});

		it("resets every change from its server page (U19)", async () => {
			await renderRouter(APP_ROUTES, { initialUrl: FOLDER_URL });
			await screen.findByLabelText("Document Markdown tour");
			await act(async () => {
				fireEvent(screen.getByLabelText("Document Markdown tour"), "accessibilityAction", {
					nativeEvent: { actionName: "trash" },
				});
			});
			await pressAlertButton("Delete");
			await waitFor(() => expect(screen.queryByLabelText("Document Markdown tour")).toBeNull());

			await act(async () => {
				screen.unmount();
			});
			await renderRouter(APP_ROUTES, { initialUrl: `/servers/${SAMPLE_SERVER_ID}` });
			expect(
				await screen.findByText("Undoes your comments, ticks and deletions."),
			).toBeOnTheScreen();
			await fireEvent.press(screen.getByRole("button", { name: "Reset sample server" }));
			expect(alerts.at(-1)).toMatchObject({
				title: "Reset the sample server?",
				message: "Your comments, ticked boxes and deletions in it are undone.",
			});
			expect(alerts.at(-1)?.buttons?.map((button) => [button.text, button.style])).toEqual([
				["Cancel", "cancel"],
				["Reset", "destructive"],
			]);
			await pressAlertButton("Reset");
			await until(async () => expect(JSON.parse(await storedOverlay()).trashed).toEqual([]));
			expect(within(screen.getByTestId("server-details-content")).queryByRole("alert")).toBeNull();
		});
	},
);
