import { describe, expect, it, jest } from "@jest/globals";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { BackHandler, StyleSheet } from "react-native";
import { HeaderHeightContext } from "expo-router/react-navigation";
import "../src/global.css";
import { ActionSheetShownContext } from "../src/action-sheet/action-sheet";
import * as android from "../src/document/DocumentActions.android";
import * as ios from "../src/document/DocumentActions";
import type { DocumentActionsProps } from "../src/document/document-actions";

const { DocumentActions } = android;

async function draw(props: Partial<DocumentActionsProps> = {}) {
	const comments = { open: 2, onPress: jest.fn() };
	const onContents = jest.fn();
	await render(
		<DocumentActions comments={comments} onContents={onContents} inFront={true} {...props} />,
	);
	return { comments, onContents };
}

const button = () => screen.getByTestId("document-actions");

describe("a document's floating actions on Android", () => {
	it("keeps the actions out of the header and leaves room under the last line", () => {
		expect(android.ACTIONS_IN_HEADER).toBe(false);
		expect(android.ACTIONS_CLEARANCE).toBeGreaterThanOrEqual(56);
	});

	it("opens Comments and Table of contents from the button, and each runs its handler", async () => {
		const { comments, onContents } = await draw();
		expect(button()).toHaveAccessibleName("Document actions");
		expect(button()).toBeCollapsed();
		expect(screen.queryByText("Comments")).toBeNull();

		await act(async () => fireEvent.press(button()));
		expect(button()).toBeExpanded();
		expect(screen.getByRole("button", { name: "Comments, 2 open" })).toBeOnTheScreen();
		expect(screen.getByRole("button", { name: "Table of contents" })).toBeOnTheScreen();

		await act(async () => fireEvent.press(screen.getByTestId("document-action-comments")));
		expect(comments.onPress).toHaveBeenCalledTimes(1);
		expect(screen.queryByTestId("document-action-comments")).toBeNull();

		await act(async () => fireEvent.press(button()));
		await act(async () => fireEvent.press(screen.getByTestId("document-action-contents")));
		expect(onContents).toHaveBeenCalledTimes(1);
		expect(screen.queryByTestId("document-action-contents")).toBeNull();
	});

	it("dims the document behind the open menu in the theme's scrim, and not when closed", async () => {
		await draw();
		expect(screen.queryByTestId("document-actions-dim")).toBeNull();
		await act(async () => fireEvent.press(button()));
		const dim = screen.getByTestId("document-actions-dim");
		// The theme's `--scrim`, resolved by Uniwind: a colour, not the transparent layer it was.
		expect(StyleSheet.flatten(dim.props.style).backgroundColor).toMatch(/^(#|rgb)/);
		await act(async () => fireEvent.press(button()));
		expect(screen.queryByTestId("document-actions-dim")).toBeNull();
	});

	it("starts the dimming where the document starts, at the header's height", async () => {
		await render(
			<HeaderHeightContext value={110}>
				<DocumentActions
					comments={{ open: 0, onPress: jest.fn() }}
					onContents={jest.fn()}
					inFront={true}
				/>
			</HeaderHeightContext>,
		);
		await act(async () => fireEvent.press(button()));
		const style = StyleSheet.flatten(screen.getByTestId("document-actions-dim").props.style);
		expect(style).toMatchObject({ top: 110, bottom: 0, left: 0, right: 0 });
	});

	it("closes on a tap outside, on the button again and on back, which goes no further", async () => {
		await draw();
		await act(async () => fireEvent.press(button()));
		expect(screen.getByTestId("document-actions-dim")).toBeOnTheScreen();
		await act(async () => fireEvent.press(screen.getByTestId("document-actions-scrim")));
		expect(screen.queryByTestId("document-action-comments")).toBeNull();

		await act(async () => fireEvent.press(button()));
		await act(async () => fireEvent.press(button()));
		expect(screen.queryByTestId("document-action-comments")).toBeNull();

		const listener = jest.spyOn(BackHandler, "addEventListener");
		await act(async () => fireEvent.press(button()));
		const onBack = listener.mock.calls.at(-1)?.[1] as () => boolean;
		let handled = false;
		await act(async () => {
			handled = onBack();
		});
		expect(handled).toBe(true);
		expect(screen.queryByTestId("document-action-comments")).toBeNull();
		listener.mockRestore();
	});

	it("is the one action itself when the document has only one", async () => {
		const { onContents } = await draw({ comments: undefined });
		expect(button()).toHaveAccessibleName("Table of contents");
		expect(button()).not.toBeCollapsed();
		expect(button()).not.toBeExpanded();
		await act(async () => fireEvent.press(button()));
		expect(onContents).toHaveBeenCalledTimes(1);
		expect(screen.queryByTestId("document-actions-scrim")).toBeNull();
	});

	it("shows nothing with no action, behind another screen or sheet, or under a list of choices", async () => {
		await draw({ comments: undefined, onContents: undefined });
		expect(screen.queryByTestId("document-actions")).toBeNull();
		await draw({ inFront: false });
		expect(screen.queryByTestId("document-actions")).toBeNull();
		await render(
			<ActionSheetShownContext value={true}>
				<DocumentActions onContents={jest.fn()} inFront={true} />
			</ActionSheetShownContext>,
		);
		expect(screen.queryByTestId("document-actions")).toBeNull();
	});
});

describe("a document's actions on iOS", () => {
	it("stay in the header, and nothing floats", async () => {
		expect(ios.ACTIONS_IN_HEADER).toBe(true);
		expect(ios.ACTIONS_CLEARANCE).toBe(0);
		await render(<ios.DocumentActions onContents={jest.fn()} inFront={true} />);
		expect(screen.queryByTestId("document-actions")).toBeNull();
	});
});
