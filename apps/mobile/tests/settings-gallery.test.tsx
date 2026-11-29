// First, before the app's modules read it.
import { VARIANT } from "./setup/development-variant";
import { describe, expect, it, jest } from "@jest/globals";
import { act, fireEvent, renderRouter, screen } from "expo-router/testing-library";
import { Uniwind } from "uniwind";
import { APP_ROUTES } from "./app-routes";

jest.mock("expo-constants", () => ({
	__esModule: true,
	ExecutionEnvironment:
		jest.requireActual<typeof import("expo-constants")>("expo-constants").ExecutionEnvironment,
	default: { expoConfig: jest.requireActual<{ default: unknown }>("../app.config").default },
}));

const ROW = "Table menu check";

describe.each(["light", "dark"] as const)(
	`the table menu check in a ${VARIANT} build (%s)`,
	(theme) => {
		it("is the last row of Settings, and opens", async () => {
			await act(async () => Uniwind.setTheme(theme));
			await renderRouter(APP_ROUTES, { initialUrl: "/settings" });
			const row = await screen.findByRole("button", { name: ROW });
			const rows = screen.getAllByRole("button").filter((button) => button.props.accessibilityHint);
			expect(rows.at(-1)).toBe(row);
			await fireEvent.press(row);
			expect(await screen.findByTestId("gallery-content")).toBeOnTheScreen();
			expect(screen).toHavePathname("/settings/gallery");
			expect(screen.getByTestId("table-menu-check-kind")).toBeOnTheScreen();
		});

		it("opens from its URL", async () => {
			await act(async () => Uniwind.setTheme(theme));
			await renderRouter(APP_ROUTES, { initialUrl: "/settings/gallery" });
			expect(await screen.findByTestId("gallery-content")).toBeOnTheScreen();
		});
	},
);
