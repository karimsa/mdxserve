import { describe, expect, it, jest } from "@jest/globals";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { DocumentEnvironmentProvider } from "@mdxserve/ui/document/environment";
import { DocumentImage } from "../src/document/DocumentImage";
import { appDocumentEnvironment } from "../src/document-environment";

/** The props the last expo-image `Image` was drawn with. */
const mockImage: {
	props: {
		style?: unknown;
		onLoad?: (event: { source: { width: number; height: number } }) => void;
	};
} = { props: {} };
jest.mock("expo-image", () => {
	const { createElement } = jest.requireActual<typeof import("react")>("react");
	const { View } = jest.requireActual<typeof import("react-native")>("react-native");
	return {
		Image: (props: { alt?: string; style?: unknown }) => {
			mockImage.props = props;
			return createElement(View, { accessibilityLabel: props.alt, style: props.style as never });
		},
	};
});

const SRC = "https://box.tail1.ts.net/__mdxserve/getAsset?path=%2Fdocs%2Fscreen.png";

/** The image's box as laid out: its width and height. */
function box() {
	const style = StyleSheet.flatten(screen.getByLabelText("screen").props.style);
	return { width: style.width, height: style.height };
}

/** The image drawn in a column of text `available` points wide, then loaded at `width`×`height`. */
async function load(available: number, width: number, height: number) {
	await render(
		<DocumentEnvironmentProvider value={appDocumentEnvironment}>
			<DocumentImage src={SRC} alt="screen" title={null} />
		</DocumentEnvironmentProvider>,
	);
	const loading = box();
	await fireEvent(screen.getByLabelText("screen").parent!, "layout", {
		nativeEvent: { layout: { x: 0, y: 0, width: available, height: 96 } },
	});
	await act(async () => mockImage.props.onLoad?.({ source: { width, height } }));
	return loading;
}

describe("a document's image", () => {
	it("holds a short box the width of the text until it loads", async () => {
		expect(await load(900, 2400, 1200)).toEqual({ width: "100%", height: 96 });
	});

	it("scales a wide image down to the text's width, as tall as its aspect ratio makes it", async () => {
		await load(900, 2400, 1200);
		// Not 1200 tall, the height its own width would give: no empty space around the picture.
		expect(box()).toEqual({ width: 900, height: 450 });
	});

	it("keeps a small image at its own size, never scaled up", async () => {
		await load(900, 300, 150);
		expect(box()).toEqual({ width: 300, height: 150 });
	});
});
