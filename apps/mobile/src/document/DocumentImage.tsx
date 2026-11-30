import { Image } from "expo-image";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useDocumentEnvironment, type ImageView } from "@mdxserve/ui/document/environment";
import { useColumnWidth } from "./column-width";

/** The box an image holds until its size is known: about a line of text, not the text's width. */
const LOADING_SIZE = 24;

interface ImageSize {
	width: number;
	height: number;
}

/**
 * The size an image is laid out at: an `<img>`'s own `width` and `height` first (one of them
 * scaled to the image's aspect ratio when only one is given), else the image's own size, then
 * scaled down to fit `column`, never up. Null until a size is known.
 */
function layoutSize(
	natural: ImageSize | null,
	width: number | undefined,
	height: number | undefined,
	column: number,
): ImageSize | null {
	let size: ImageSize | null = null;
	if (width !== undefined && height !== undefined) size = { width, height };
	else if (natural !== null && natural.width > 0 && natural.height > 0) {
		if (width !== undefined) size = { width, height: (width * natural.height) / natural.width };
		else if (height !== undefined)
			size = { width: (height * natural.width) / natural.height, height };
		else size = natural;
	}
	if (size === null || column <= 0) return size;
	const fitted = Math.min(size.width, column);
	return { width: fitted, height: (fitted * size.height) / size.width };
}

/**
 * A document's image through expo-image (cached on the device), sized as the web sizes an
 * `<img>`: at the `<img>`'s own `width` and `height` when it gives them, else one image pixel to
 * a point (what expo-image's `onLoad` reports, SVGs included), never wider than the text column,
 * as tall as its aspect ratio makes it. Until its size is known it holds a box about a line tall.
 *
 * Its width and height are numbers worked out here from the column's width
 * (`ColumnWidthContext`), never percentages: an image sits inside a line of text, and iOS lays
 * an inline view out without honouring a percentage width or `maxWidth`, so each badge filled
 * the line. Two small images in one line sit side by side.
 *
 * One that cannot load says so in a quiet line, with its alt text. VoiceOver reads the alt
 * text as the image's label.
 */
export function DocumentImage({ src, alt, width, height }: ImageView) {
	// The session's Bearer header, for an image on a server that needs pairing.
	const headers = useDocumentEnvironment().assetHeaders?.(src);
	const [loaded, setLoaded] = useState<{ src: string; size: ImageSize } | null>(null);
	const column = useColumnWidth();
	const size = layoutSize(loaded?.src === src ? loaded.size : null, width, height, column);
	// A failure is remembered for this URL with these credentials: a new token tries again.
	const attempt = `${src} ${headers?.Authorization ?? ""}`;
	const [failedSrc, setFailedSrc] = useState<string | null>(null);
	if (failedSrc === attempt) {
		return (
			<Text className="font-sans text-[length:var(--size-sm)] text-text-subtle" role="img">
				{alt === "" ? "Image could not be loaded" : `Image could not be loaded: ${alt}`}
			</Text>
		);
	}
	return (
		<View className="my-2">
			<Image
				source={{ uri: src, headers }}
				alt={alt}
				accessible={true}
				accessibilityLabel={alt}
				contentFit="contain"
				transition={0}
				onLoad={(event) =>
					setLoaded({ src, size: { width: event.source.width, height: event.source.height } })
				}
				onError={() => setFailedSrc(attempt)}
				style={[styles.image, size ?? styles.loading]}
			/>
		</View>
	);
}

const styles = StyleSheet.create({
	image: { borderRadius: 6 },
	loading: { width: LOADING_SIZE, height: LOADING_SIZE },
});
