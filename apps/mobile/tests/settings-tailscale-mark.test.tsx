import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { act, renderRouter, screen, within } from "expo-router/testing-library";
import { Uniwind } from "uniwind";
import { APP_ROUTES } from "./app-routes";
import { OFFICIAL_MARK } from "../src/tailscale/TailscaleMark";

jest.mock("expo-constants", () => ({
	__esModule: true,
	ExecutionEnvironment:
		jest.requireActual<typeof import("expo-constants")>("expo-constants").ExecutionEnvironment,
	default: { expoConfig: jest.requireActual<{ default: unknown }>("../app.config").default },
}));

const ASSETS = path.join(__dirname, "../assets/tailscale");

/** The files as they came in Tailscale's media kit (assets/tailscale/SOURCE.md). */
const OFFICIAL_FILES = {
	dark: {
		file: "Tailscale_icon_wht_rgb.svg",
		sha256: "d5041ad5b4138b3f6bab58cb7e4f424f5871f1c767c4d475d271a7060c8c1886",
	},
	light: {
		file: "Tailscale_icon_blk_rgb.svg",
		sha256: "f809040e6675344eafa6945ebcdbba83d1d9503ea12281c0db3f6c6952bada63",
	},
};

/** What an official file draws: its viewBox, its two classes' fill, the faint opacity, its paths. */
function readMark(file: string) {
	const svg = readFileSync(path.join(ASSETS, file), "utf8");
	const fills = [...svg.matchAll(/fill:\s*(#[0-9a-f]+);/gi)].map((match) => match[1]);
	return {
		viewBox: /viewBox="([^"]+)"/.exec(svg)?.[1],
		fills,
		faintOpacity: Number(/fill-opacity:\s*([0-9.]+);/.exec(svg)?.[1]),
		dots: [...svg.matchAll(/<path class="(st[01])" d="([^"]+)"\/>/g)].map((match) => ({
			d: match[2],
			faint: match[1] === "st1",
		})),
		other: svg.match(/<(script|image|use|a|foreignObject)\b|href=|url\(/g),
	};
}

interface HostElement {
	type: string;
	props: Record<string, unknown>;
	children: (HostElement | string)[] | null;
}

/** The `d` of every path drawn inside the element with `testID`. */
function pathsUnder(tree: unknown, testID: string, inside = false): string[] {
	if (tree === null || typeof tree !== "object") return [];
	if (Array.isArray(tree)) return tree.flatMap((child) => pathsUnder(child, testID, inside));
	const element = tree as HostElement;
	const insideMark = inside || element.props.testID === testID;
	const own = insideMark && typeof element.props.d === "string" ? [element.props.d] : [];
	return [...own, ...pathsUnder(element.children ?? [], testID, insideMark)];
}

afterEach(async () => {
	await act(async () => Uniwind.setTheme("light"));
});

describe("Tailscale's mark", () => {
	it.each(Object.entries(OFFICIAL_FILES))(
		"is the %s file from Tailscale's media kit, byte for byte",
		(_, { file, sha256 }) => {
			const bytes = readFileSync(path.join(ASSETS, file));
			expect(createHash("sha256").update(bytes).digest("hex")).toBe(sha256);
			expect(readMark(file).other).toBeNull();
		},
	);

	it.each(["dark", "light"] as const)(
		"is drawn with the %s file's own viewBox, fill, opacity and paths",
		(theme) => {
			const official = readMark(OFFICIAL_FILES[theme].file);
			expect(official.viewBox).toBe(OFFICIAL_MARK.viewBox);
			expect(official.fills).toEqual([OFFICIAL_MARK.fill[theme]]);
			expect(official.faintOpacity).toBe(OFFICIAL_MARK.faintOpacity);
			expect(official.dots).toEqual(OFFICIAL_MARK.dots);
		},
	);
});

describe.each(["light", "dark"] as const)("the Tailscale page's tile (%s)", (theme) => {
	it("shows Tailscale's mark for this theme, out of VoiceOver's way", async () => {
		await act(async () => Uniwind.setTheme(theme));
		await renderRouter(APP_ROUTES, { initialUrl: "/settings/tailscale" });
		const page = within(await screen.findByTestId("tailscale-settings-content"));
		const mark = await page.findByTestId(`tailscale-mark-${theme}`, {
			includeHiddenElements: true,
		});
		expect(mark.props.accessibilityElementsHidden).toBe(true);
		// Every dot of the file, in its order, drawn under the mark.
		expect(pathsUnder(screen.toJSON(), `tailscale-mark-${theme}`)).toEqual(
			OFFICIAL_MARK.dots.map((dot) => dot.d),
		);
		expect(page.queryByTestId(`tailscale-mark-${theme === "dark" ? "light" : "dark"}`)).toBeNull();
		expect(page.getByRole("heading", { name: "Connect Tailscale" })).toBeOnTheScreen();
	});
});
