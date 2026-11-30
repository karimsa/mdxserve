import { describe, expect, it, jest } from "@jest/globals";
import { act, render, screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { DocumentEnvironmentProvider } from "@mdxserve/ui/document/environment";
import { DocumentImage } from "../src/document/DocumentImage";
import { appDocumentEnvironment } from "../src/document-environment";

/** The props the last expo-image `Image` was drawn with. */
const mockImage: {
	props: { onLoad?: (event: { source: { width: number; height: number } }) => void };
} = { props: {} };
jest.mock("expo-image", () => {
	const { createElement } = jest.requireActual<typeof import("react")>("react");
	const { View } = jest.requireActual<typeof import("react-native")>("react-native");
	return {
		Image: (props: { alt?: string; style?: unknown }) => {
			mockImage.props = props as typeof mockImage.props;
			return createElement(View, { accessibilityLabel: props.alt, style: props.style as never });
		},
	};
});

type Style = {
	width?: number | string;
	maxWidth?: number;
	height?: number;
	aspectRatio?: number;
};

/** A length as Yoga resolves it against its parent's width. */
function resolve(length: number | string | undefined, parent: number): number {
	if (typeof length === "number") return length;
	if (typeof length === "string" && length.endsWith("%"))
		return (parent * Number.parseFloat(length)) / 100;
	return parent;
}

/**
 * A box laid out as Yoga lays it out, for the properties the image uses: its width from its
 * parent's, capped by `maxWidth`; its height given, or from `aspectRatio`, which Yoga applies to
 * the width before `maxWidth` caps it (the bug a node with all three had).
 */
function layOut(style: Style, parent: number): { width: number; height: number } {
	const unclamped = resolve(style.width, parent);
	const width = Math.min(unclamped, style.maxWidth ?? Number.POSITIVE_INFINITY);
	const height = style.height ?? (style.aspectRatio ? unclamped / style.aspectRatio : 0);
	return { width, height };
}

/** Where the image is drawn in a column of text `column` points wide: its frame, then itself. */
function drawn(column: number) {
	const image = screen.getByLabelText("screen");
	const frame = layOut(StyleSheet.flatten(image.parent!.props.style) as Style, column);
	return layOut(StyleSheet.flatten(image.props.style) as Style, frame.width);
}

/** The image drawn, then loaded with the size expo-image reports for it. */
async function load(width: number, height: number) {
	await render(
		<DocumentEnvironmentProvider value={appDocumentEnvironment}>
			<DocumentImage src="https://box.tail1.ts.net/screen" alt="screen" title={null} />
		</DocumentEnvironmentProvider>,
	);
	await act(async () => mockImage.props.onLoad?.({ source: { width, height } }));
}

describe("a document's image, one image pixel to a point as on the web", () => {
	it("holds a short box the width of the text until it loads", async () => {
		await render(
			<DocumentEnvironmentProvider value={appDocumentEnvironment}>
				<DocumentImage src="https://box.tail1.ts.net/screen" alt="screen" title={null} />
			</DocumentEnvironmentProvider>,
		);
		expect(drawn(900)).toEqual({ width: 900, height: 96 });
	});

	it("scales a 2400×1200 image down to a 900 pt column, 900×450", async () => {
		await load(2400, 1200);
		expect(drawn(900)).toEqual({ width: 900, height: 450 });
	});

	it("fills the column with the README's 1531×784 screenshot, at its aspect ratio", async () => {
		await load(1531, 784);
		const { width, height } = drawn(900);
		expect(width).toBe(900);
		expect(height).toBeCloseTo((900 * 784) / 1531, 6);
	});

	it("keeps a 300×150 image at its own size, never scaled up", async () => {
		await load(300, 150);
		expect(drawn(900)).toEqual({ width: 300, height: 150 });
	});

	it("keeps an 80×20 SVG badge at 80×20", async () => {
		await load(80, 20);
		expect(drawn(900)).toEqual({ width: 80, height: 20 });
	});
});
