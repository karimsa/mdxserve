// First, before the app's modules read it.
import { VARIANT } from "./setup/release-variant";
import { describe, expect, it, jest } from "@jest/globals";
import { act, renderRouter, screen } from "expo-router/testing-library";
import { Uniwind } from "uniwind";
import { APP_ROUTES } from "./app-routes";

jest.mock("expo-constants", () => ({
	__esModule: true,
	ExecutionEnvironment:
		jest.requireActual<typeof import("expo-constants")>("expo-constants").ExecutionEnvironment,
	default: { expoConfig: jest.requireActual<{ default: unknown }>("../app.config").default },
}));

const ROW = "Component gallery";

describe.each(["light", "dark"] as const)(
	`the component gallery in a ${VARIANT} build (%s)`,
	(theme) => {
		it("is not on the Settings list", async () => {
			await act(async () => Uniwind.setTheme(theme));
			await renderRouter(APP_ROUTES, { initialUrl: "/settings" });
			expect(await screen.findByRole("button", { name: "About" })).toBeOnTheScreen();
			expect(screen.queryByRole("button", { name: ROW })).toBeNull();
			expect(screen.queryByText(ROW)).toBeNull();
		});

		// A link to mdxserve://settings/gallery opens this same path.
		it("cannot be opened from its URL, which goes to Settings", async () => {
			await act(async () => Uniwind.setTheme(theme));
			await renderRouter(APP_ROUTES, { initialUrl: "/settings/gallery" });
			expect(await screen.findByTestId("settings-content")).toBeOnTheScreen();
			expect(screen).toHavePathname("/settings");
			expect(screen.queryByTestId("gallery-content")).toBeNull();
			expect(screen.queryByText("Selection check")).toBeNull();
			expect(screen.queryByText(ROW)).toBeNull();
		});
	},
);
