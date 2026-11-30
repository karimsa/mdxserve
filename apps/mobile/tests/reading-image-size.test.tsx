import { describe, expect, it, jest } from "@jest/globals";
import { act, render, screen } from "@testing-library/react-native";
import { StyleSheet, Text } from "react-native";
import { DocumentEnvironmentProvider } from "@mdxserve/ui/document/environment";
import { DocumentImage } from "../src/document/DocumentImage";
import { ColumnWidthContext } from "../src/document/column-width";
import { appDocumentEnvironment } from "../src/document-environment";

/** The props the last expo-image `Image` was drawn with. */
const mockImage: {
	props: {
		onLoad?: (event: {
			source: { width: number; height: number; mediaType: string | null };
		}) => void;
	};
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

/** The image's own width and height as styled: numbers, never percentages. */
function box() {
	const style = StyleSheet.flatten(screen.getByLabelText("image").props.style);
	return { width: style.width, height: style.height };
}

/**
 * The image drawn inside a line of text, as a document draws it, in a text column `column`
 * points wide (none: the window's), with an `<img>`'s own `width` and `height` when it has them.
 */
async function draw(column: number | null, own: { width?: number; height?: number } = {}) {
	const image = (
		<Text>
			<DocumentImage src="https://box.tail1.ts.net/image" alt="image" title={null} {...own} />
		</Text>
	);
	await render(
		<DocumentEnvironmentProvider value={appDocumentEnvironment}>
			{column === null ? image : <ColumnWidthContext value={column}>{image}</ColumnWidthContext>}
		</DocumentEnvironmentProvider>,
	);
}

/** expo-image's report of the loaded image's size, one pixel to a point. */
async function load(width: number, height: number, mediaType = "image/png") {
	await act(async () => mockImage.props.onLoad?.({ source: { width, height, mediaType } }));
}

describe("a document's image, one image pixel to a point as on the web", () => {
	it("holds a box about a line tall, not the text's width, until its size is known", async () => {
		await draw(900);
		expect(box()).toEqual({ width: 24, height: 24 });
	});

	it("keeps an 80×20 SVG badge in a line of text at 80×20, in numbers", async () => {
		await draw(900);
		await load(80, 20, "image/svg+xml");
		expect(box()).toEqual({ width: 80, height: 20 });
	});

	it("fills a 900 pt column with the README's 1531×784 screenshot, at its aspect ratio", async () => {
		await draw(900);
		await load(1531, 784, "image/jpeg");
		expect(box().width).toBe(900);
		expect(box().height).toBeCloseTo((900 * 784) / 1531, 6);
	});

	it("scales a 2400×1200 image down to a 900 pt column, 900×450", async () => {
		await draw(900);
		await load(2400, 1200, "image/jpeg");
		expect(box()).toEqual({ width: 900, height: 450 });
	});

	it("keeps a 300×150 image at its own size, never scaled up", async () => {
		await draw(900);
		await load(300, 150);
		expect(box()).toEqual({ width: 300, height: 150 });
	});

	it("scales even a badge down to a column narrower than it", async () => {
		await draw(50);
		await load(80, 20, "image/svg+xml");
		expect(box()).toEqual({ width: 50, height: 12.5 });
	});

	it("takes an <img>'s own width and height first, before the image loads", async () => {
		await draw(900, { width: 96, height: 96 });
		expect(box()).toEqual({ width: 96, height: 96 });
		// One given: the other from the image's aspect ratio.
		await draw(900, { width: 200 });
		await load(1000, 500);
		expect(box()).toEqual({ width: 200, height: 100 });
	});

	it("takes the window's width inside the side insets until the column is measured", async () => {
		// Jest's window is 750 pt wide; the side insets are a 16 pt gutter each side.
		await draw(null);
		await load(2400, 1200, "image/jpeg");
		expect(box()).toEqual({ width: 718, height: 359 });
	});
});
