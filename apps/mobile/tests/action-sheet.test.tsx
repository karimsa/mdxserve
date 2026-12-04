import { describe, expect, it, jest } from "@jest/globals";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { ActionSheetContext, type ShowActionSheet } from "../src/action-sheet/action-sheet";
import { SortButton } from "../src/library/SortButton";

// The iOS sheets themselves are covered where they are used (library, table menu and diagram
// tests); this is the seam Android's host (ActionSheetHost.android.tsx) plugs into.
describe("a list of choices", () => {
	it("is shown by the host the app provides, and its choice comes back", async () => {
		const show = jest.fn<ShowActionSheet>((_request, onChoice) => onChoice(1));
		const onChange = jest.fn();
		await render(
			<ActionSheetContext value={show}>
				<SortButton sort="name" onChange={onChange} />
			</ActionSheetContext>,
		);
		await act(async () => fireEvent.press(screen.getByTestId("folder-sort")));
		expect(show.mock.calls[0]?.[0]).toEqual({
			title: "Sort by",
			options: ["Name ✓", "Last modified", "Cancel"],
			cancelButtonIndex: 2,
		});
		expect(onChange).toHaveBeenCalledWith("modified");
	});
});
