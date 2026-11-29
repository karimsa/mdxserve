import { describe, expect, it, jest } from "@jest/globals";
import { act, render, screen } from "@testing-library/react-native";
import * as SplashScreen from "expo-splash-screen";
import { Text } from "react-native";
import { ServersProvider } from "../src/servers/ServersProvider";
import { Opening } from "../src/opening/Opening";

// The app's own build, so the cold start's opening is shown, and an overlay that fails to draw.
jest.mock("expo-constants", () => ({
	__esModule: true,
	default: { executionEnvironment: "bare" },
}));
jest.mock("expo-splash-screen", () => ({
	preventAutoHideAsync: jest.fn(async () => true),
	setOptions: jest.fn(),
	hide: jest.fn(),
}));
jest.mock("../src/opening/OpeningOverlay", () => ({
	OpeningOverlay: () => {
		throw new Error("The overlay could not be drawn");
	},
}));

describe("an opening that fails", () => {
	it("goes at once and hides the launch screen, leaving the app usable", async () => {
		jest.spyOn(console, "error").mockImplementation(() => {});
		await render(
			<ServersProvider
				storage={{ getItem: async () => null, setItem: async () => {} }}
				probe={async () => ({ kind: "failed", cause: "none" })}
			>
				<Text>The app</Text>
				<Opening />
			</ServersProvider>,
		);
		await act(async () => {});
		expect(SplashScreen.hide).toHaveBeenCalled();
		expect(screen.getByText("The app")).toBeOnTheScreen();
		expect(screen.queryByTestId("opening", { includeHiddenElements: true })).toBeNull();
	});
});
