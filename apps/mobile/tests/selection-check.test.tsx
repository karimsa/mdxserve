import { describe, expect, it, jest } from "@jest/globals";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { processColor, StyleSheet } from "react-native";
import "../src/global.css";
import type { NativeTextRun } from "../modules/selectable-text";
import { SelectionCheck } from "../src/selection/SelectionCheck";

// The development build's native view, as a host element the test reads the props of.
jest.mock("../modules/selectable-text", () => {
	const { createElement } = jest.requireActual<typeof import("react")>("react");
	return {
		SelectableTextView: (props: object) => createElement("SelectableTextView", props),
		runsFormats: { native: 2, script: 2 },
		selectableCells: true,
	};
});

const clipboard = { text: "" };
jest.mock("expo-clipboard", () => ({
	setStringAsync: async () => true,
	getStringAsync: async () => clipboard.text,
}));

interface Host {
	type: string;
	props: Record<string, any>;
	children: (Host | string)[] | null;
}

function hosts(tree: unknown): Host[] {
	if (!tree || typeof tree !== "object") return [];
	if (Array.isArray(tree)) return tree.flatMap(hosts);
	const host = tree as Host;
	return [host, ...hosts(host.children ?? [])];
}

function codeViews(): Host[] {
	return hosts(screen.toJSON()).filter(
		(host) => host.type === "SelectableTextView" && host.props.wraps === false,
	);
}

function joined(view: Host): string {
	return (view.props.runs as NativeTextRun[]).map((run) => run.text).join("");
}

describe("the selection check's code samples", () => {
	it("draws the short sample selectable with its tokens, prints its sizes, and its Comment", async () => {
		await render(<SelectionCheck />);
		const [short] = codeViews();
		expect(codeViews()).toHaveLength(1);
		const value = joined(short);
		expect(value.split("\n")).toHaveLength(8);
		expect(value).toContain("\t");
		expect(value).toContain("   \n}\n\n\n");
		expect(value.split("\n").some((line) => line.length === 200)).toBe(true);
		expect(new Set((short.props.runs as NativeTextRun[]).map((run) => run.color)).size).toBe(4);
		expect((short.props.runs as NativeTextRun[]).some((run) => run.underline)).toBe(true);
		expect(screen.getByTestId("code-check-sizes")).toHaveTextContent(/^short \(8 lines/);
		const start = value.indexOf("return");
		await act(async () =>
			short.props.onComment({ nativeEvent: { start, end: start + 6, text: "return" } }),
		);
		expect(screen.getByTestId("code-check-anchor")).toHaveTextContent(
			'Last Comment on code: heading "Code check", quote "return"',
		);
	});

	it("compares the clipboard with the short sample, as JSON", async () => {
		await render(<SelectionCheck />);
		clipboard.text = "\treturn";
		await fireEvent.press(screen.getByTestId("code-check-compare"));
		expect(screen.getByTestId("code-check-clipboard")).toHaveTextContent(
			'Clipboard "\\treturn", 7 units; substring of the short sample: yes',
		);
		clipboard.text = "elsewhere";
		await fireEvent.press(screen.getByTestId("code-check-compare"));
		expect(screen.getByTestId("code-check-clipboard")).toHaveTextContent(
			/substring of the short sample: no$/,
		);
	});

	it("shows the long samples on request: 1,000 lines with 4,999 coloured runs, and 3,000 plain", async () => {
		await render(<SelectionCheck />);
		await fireEvent.press(screen.getByText(/^Show the long samples/));
		const [, long, plain] = codeViews();
		expect(joined(long).split("\n")).toHaveLength(1000);
		expect(joined(long).length).toBeGreaterThan(60_000);
		expect(long.props.runs.length).toBe(4999);
		expect(joined(plain).split("\n")).toHaveLength(3000);
	});

	it("colours the Text drawing of the short sample from the same tokens as the selectable one", async () => {
		await render(<SelectionCheck />);
		const [short] = codeViews();
		const keyword = (short.props.runs as NativeTextRun[]).find((run) => run.text === "function");
		// The Text copy draws "function" as a nested Text of its own, in a colour of its own.
		const nested = hosts(screen.toJSON()).filter(
			(host) =>
				host.type === "Text" && host.children?.length === 1 && host.children[0] === "function",
		);
		expect(keyword).toBeDefined();
		expect(nested.length).toBeGreaterThan(0);
		const color = StyleSheet.flatten(nested[0].props.style)?.color;
		expect(processColor(color as string)).toBe(keyword?.color);
		expect(
			screen.getByText(/^Selectable code, short sample in colour\. Line 2 ends in three spaces/),
		).toBeTruthy();
	});

	it("draws the small table's 36 cells as native text and prints its heights", async () => {
		await render(<SelectionCheck />);
		const cells = hosts(screen.toJSON()).filter(
			(host) => host.type === "SelectableTextView" && host.props.textAlign !== undefined,
		);
		// The Text copy of the table draws none.
		expect(cells).toHaveLength(36);
		expect(screen.getByTestId("table-check-36")).toHaveTextContent(
			/^36 cells \(every cell native\)/,
		);
		await fireEvent.press(screen.getByText(/^Show the large table/));
		expect(screen.getByTestId("table-check-246")).toHaveTextContent(
			/^246 cells \(body cells on a long press\)/,
		);
	});
});
