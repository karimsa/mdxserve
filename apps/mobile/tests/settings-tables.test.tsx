import { beforeEach, describe, expect, it } from "@jest/globals";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, fireEvent, renderRouter, screen, waitFor, within } from "expo-router/testing-library";
import { Slot } from "expo-router";
import { View } from "react-native";
import { Uniwind } from "uniwind";
import "../src/global.css";
import { createMemoryBlockStorage } from "@mdxserve/ui/block-state/storage";
import { BlockStateStorageContext } from "@mdxserve/ui/block-state/useBlockState";
import DataTable from "@mdxserve/ui/builtins/DataTable";
import { TABLE_NUMBERS_STORAGE_KEY } from "@mdxserve/ui/data-table/number-display";
import TablesSettings from "../app/(tabs)/settings/tables";
import { TableNumbersProvider } from "../src/preferences/TableNumbersProvider";
import { deviceStorage } from "../src/servers/device-storage";
import type { KeyValueStorage } from "../src/servers/storage";
import { APP_ROUTES } from "./app-routes";
import { loadCompiledStylesheet, resolveTheme, unusable } from "./stylesheet/analyze.js";
import { classesInAppSource } from "./stylesheet/source-classes.js";

const sheet = loadCompiledStylesheet();

beforeEach(async () => {
	await AsyncStorage.clear();
});

/**
 * The root's provider, the Tables screen and a table on screen together: a change on the screen
 * must reach the table at once.
 */
function WithTable() {
	return (
		<TableNumbersProvider storage={deviceStorage}>
			<BlockStateStorageContext value={createMemoryBlockStorage()}>
				<View style={{ flex: 1 }}>
					<Slot />
				</View>
				<DataTable
					id="numbers"
					columns={[
						{ key: "count", label: "Count", type: "number" },
						{ key: "time", label: "Time", type: "time", unit: "ms" },
						{ key: "price", label: "Price", type: "currency", currency: "USD" },
					]}
					data={[{ count: 3.14159, time: 1234, price: 9.999 }]}
				/>
			</BlockStateStorageContext>
		</TableNumbersProvider>
	);
}

const cellText = (column: number) =>
	within(screen.getByTestId(`data-table-numbers-cell-0-${column}`)).getByText(/./).props
		.children as string;

const stored = async () => JSON.parse((await AsyncStorage.getItem(TABLE_NUMBERS_STORAGE_KEY))!);

describe("the Tables screen's classes", () => {
	it.each(["light", "dark"])("are in the compiled stylesheet with usable values (%s)", (theme) => {
		const { classes } = resolveTheme(sheet, theme);
		const names = classesInAppSource("app/(tabs)/settings/tables.tsx");
		expect(names.length).toBeGreaterThan(2);
		expect(names.filter((name) => !(name in classes))).toEqual([]);
		expect(
			names.flatMap((name) =>
				Object.entries(classes[name]).flatMap(([property, value]) =>
					unusable(value) ? [`${name} ${property}`] : [],
				),
			),
		).toEqual([]);
	});
});

describe.each(["light", "dark"] as const)("Settings > Tables (%s)", (theme) => {
	beforeEach(async () => {
		await act(() => Uniwind.setTheme(theme));
	});

	it("opens from the categories and starts rounded to 2 places", async () => {
		await renderRouter(APP_ROUTES, { initialUrl: "/settings" });
		await fireEvent.press(screen.getByRole("button", { name: "Tables" }));
		expect(screen).toHavePathname("/settings/tables");
		const tables = within(await screen.findByTestId("tables-content"));
		expect(tables.getByText("Round numbers")).toBeOnTheScreen();
		expect(tables.getByText("Decimal places")).toBeOnTheScreen();
		expect(screen.getByTestId("tables-round").props.value).toBe(true);
		expect(screen.getByTestId("tables-places").props.selectedIndex).toBe(2);
		expect(screen.getByTestId("tables-places").props.enabled).toBe(true);
		expect(tables.getByText("Rounded to 2 places: 3.14159 shows as 3.14.")).toBeOnTheScreen();
		// Settings autosave: nothing to confirm.
		expect(tables.queryByText(/Save|Apply/)).toBeNull();
	});

	it("rounds the tables on screen at once, saves each change, and off restores every digit", async () => {
		await renderRouter({ _layout: WithTable, index: TablesSettings }, { initialUrl: "/" });
		await screen.findByTestId("tables-content");
		expect(cellText(0)).toBe("3.14");
		expect(cellText(1)).toBe("1.23 s");
		expect(cellText(2)).toBe("$10.00");

		await act(async () =>
			fireEvent(screen.getByTestId("tables-places"), "change", {
				nativeEvent: { selectedSegmentIndex: 0 },
			}),
		);
		expect(cellText(0)).toBe("3");
		expect(cellText(1)).toBe("1 s");
		await waitFor(async () => expect(await stored()).toEqual({ round: true, places: 0 }));
		await waitFor(() => expect(screen.queryByTestId("tables-saving")).toBeNull());

		await act(async () => fireEvent(screen.getByTestId("tables-round"), "valueChange", false));
		expect(cellText(0)).toBe("3.14159");
		expect(cellText(1)).toBe("1.234 s");
		expect(cellText(2)).toBe("$10.00");
		expect(screen.getByTestId("tables-places").props.enabled).toBe(false);
		expect(screen.getByText("Turn on Round numbers to choose.")).toBeOnTheScreen();
		await waitFor(async () => expect(await stored()).toEqual({ round: false, places: 0 }));
	});

	it("says it is saving until the write lands, and why a write failed", async () => {
		// Writes that wait for the test, then one that fails.
		let finish!: () => void;
		const writes: (() => Promise<void>)[] = [
			() => new Promise<void>((resolve) => (finish = resolve)),
			async () => {
				throw new Error("disk full");
			},
		];
		const storage: KeyValueStorage = {
			getItem: async () => null,
			setItem: () => writes.shift()!(),
		};
		function Flaky() {
			return (
				<TableNumbersProvider storage={storage}>
					<Slot />
				</TableNumbersProvider>
			);
		}
		await renderRouter({ _layout: Flaky, index: TablesSettings }, { initialUrl: "/" });
		await screen.findByTestId("tables-content");
		await act(async () => fireEvent(screen.getByTestId("tables-round"), "valueChange", false));
		expect(screen.getByText("Saving the table setting…")).toBeOnTheScreen();
		await act(async () => finish());
		await waitFor(() => expect(screen.queryByTestId("tables-saving")).toBeNull());
		await act(async () => fireEvent(screen.getByTestId("tables-round"), "valueChange", true));
		expect(
			await screen.findByText(/The table setting was not saved on this device: Error: disk full/),
		).toBeOnTheScreen();
		// The last saved choice comes back.
		expect(screen.getByTestId("tables-round").props.value).toBe(false);
	});

	it("keeps the choice across a restart", async () => {
		await AsyncStorage.setItem(
			TABLE_NUMBERS_STORAGE_KEY,
			JSON.stringify({ round: true, places: 4 }),
		);
		await renderRouter({ _layout: WithTable, index: TablesSettings }, { initialUrl: "/" });
		await waitFor(() => expect(cellText(0)).toBe("3.1416"));
		expect(screen.getByTestId("tables-places").props.selectedIndex).toBe(4);
	});
});
