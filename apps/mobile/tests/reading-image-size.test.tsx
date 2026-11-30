import { describe, expect, it, jest } from "@jest/globals";
import { act, render, screen, waitFor } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { DocumentEnvironmentProvider } from "@mdxserve/ui/document/environment";
import { DocumentImage } from "../src/document/DocumentImage";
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

/** The image drawn at `src`, with an `<img>`'s own `width` and `height` when it has them. */
async function draw(src: string, own: { width?: number; height?: number } = {}) {
	await render(
		<DocumentEnvironmentProvider value={appDocumentEnvironment}>
			<DocumentImage src={src} alt="screen" title={null} {...own} />
		</DocumentEnvironmentProvider>,
	);
}

/** The image drawn, then loaded with the size expo-image reports for it. */
async function load(width: number, height: number, mediaType: string | null = "image/jpeg") {
	await draw("https://box.tail1.ts.net/screen");
	await act(async () => mockImage.props.onLoad?.({ source: { width, height, mediaType } }));
}

/** The markup each SVG URL answers with. */
const mockSvgs = new Map<string, string>();
const fetchMock = jest.fn(async (url: string, _init?: RequestInit) => {
	const markup = mockSvgs.get(url);
	return { ok: markup !== undefined, text: async () => markup ?? "" };
});
globalThis.fetch = fetchMock as unknown as typeof fetch;

describe("a document's image, one image pixel to a point as on the web", () => {
	it("holds a box about a line tall, not the text's width, until its size is known", async () => {
		await draw("https://box.tail1.ts.net/screen");
		expect(drawn(900)).toEqual({ width: 24, height: 24 });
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

	it("sizes an SVG badge from its markup, 80×20, not from the larger size expo-image reports", async () => {
		// A shields.io badge: no .svg in its path, so it is known to be an SVG once it loads.
		const badge = "https://img.shields.io/badge/license-MIT-blue";
		mockSvgs.set(
			badge,
			'<svg xmlns="http://www.w3.org/2000/svg" width="80" height="20" role="img">',
		);
		await draw(badge);
		await act(async () =>
			mockImage.props.onLoad?.({
				source: { width: 1000, height: 250, mediaType: "image/svg+xml" },
			}),
		);
		// Until the markup is read it keeps its small box, never the reported 1000×250.
		await waitFor(() => expect(drawn(900)).toEqual({ width: 80, height: 20 }));
		expect(fetchMock).toHaveBeenCalledWith(badge, { headers: undefined });
	});

	it("reads an SVG named by its path before it loads", async () => {
		const logo = "https://box.tail1.ts.net/logo.svg";
		mockSvgs.set(logo, '<svg viewBox="0 0 48 32"></svg>');
		await draw(logo);
		await waitFor(() => expect(drawn(900)).toEqual({ width: 48, height: 32 }));
	});

	it("takes an <img>'s own width and height first, before the image loads", async () => {
		await draw("https://box.tail1.ts.net/logo.png", { width: 96, height: 96 });
		expect(drawn(900)).toEqual({ width: 96, height: 96 });
		// One given: the other from the image's aspect ratio.
		await draw("https://box.tail1.ts.net/wide.png", { width: 200 });
		await act(async () =>
			mockImage.props.onLoad?.({ source: { width: 1000, height: 500, mediaType: "image/png" } }),
		);
		expect(drawn(900)).toEqual({ width: 200, height: 100 });
	});
});
