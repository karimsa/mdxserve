import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { renderHook } from "@testing-library/react-native";
import { useFonts, type FontFamilyDefinition } from "expo-font";
import { Platform } from "react-native";
import { useAppFonts } from "../src/fonts";

jest.mock("expo-font", () => ({ useFonts: jest.fn(() => [true, null]) }));

describe("the app's typefaces", () => {
	const platform = Platform.OS;
	afterEach(() => {
		Platform.OS = platform;
		jest.mocked(useFonts).mockClear();
	});

	async function loaded() {
		await renderHook(() => useAppFonts());
		return jest.mocked(useFonts).mock.calls[0][0];
	}

	it("loads one face per file on iOS, which finds each file's family by its own name", async () => {
		Platform.OS = "ios";
		expect(Object.keys(await loaded())).toEqual([
			"Manrope_400Regular",
			"Manrope_500Medium",
			"Manrope_600SemiBold",
			"Manrope_700Bold",
			"Manrope_800ExtraBold",
			"JetBrainsMono_400Regular",
			"JetBrainsMono_500Medium",
		]);
	});

	it("loads each family whole under the tokens' name on Android, its faces by weight", async () => {
		Platform.OS = "android";
		const families = (await loaded()) as FontFamilyDefinition[];
		expect(
			families.map(({ fontFamily, fontDefinitions }) => [
				fontFamily,
				fontDefinitions.map((face) => face.weight),
			]),
		).toEqual([
			["Manrope", [400, 500, 600, 700, 800]],
			["JetBrains Mono", [400, 500]],
		]);
	});
});
