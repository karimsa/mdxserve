import { describe, expect, it, jest } from "@jest/globals";
import { act, fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";
import { APP_ROUTES } from "./app-routes";

// Expo Go, which shows its own launch screen: no opening on the cold start, so the only one
// on the screen is the gallery's replay.
jest.mock("expo-constants", () => ({
	__esModule: true,
	default: {
		expoConfig: jest.requireActual<{ default: unknown }>("../app.config").default,
		executionEnvironment: "storeClient",
	},
}));

/** The opening is hidden from VoiceOver, so queries must ask for hidden elements. */
const HIDDEN = { includeHiddenElements: true };

describe("the gallery's Replay opening", () => {
	it("plays the opening over the app, which then goes", async () => {
		await renderRouter(APP_ROUTES, { initialUrl: "/settings/gallery" });
		expect(screen.queryByTestId("opening", HIDDEN)).toBeNull();
		await fireEvent.press(screen.getByLabelText("Replay opening"));
		const overlay = screen.getByTestId("opening", HIDDEN);
		expect(overlay).toBeOnTheScreen();
		await act(async () => {
			fireEvent(overlay, "layout", {
				nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 844 } },
			});
		});
		await waitFor(() => expect(screen.queryByTestId("opening", HIDDEN)).toBeNull(), {
			timeout: 2000,
		});
		expect(screen).toHavePathname("/settings/gallery");
	});
});
