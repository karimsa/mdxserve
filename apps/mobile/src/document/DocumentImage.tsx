import { Image } from "expo-image";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useDocumentEnvironment, type ImageView } from "@mdxserve/ui/document/environment";

/** How tall an image's box is until the image says its own size. */
const LOADING_HEIGHT = 96;

/**
 * A document's image through expo-image (cached on the device), sized as the web sizes an
 * `<img>`: one image pixel to a point (expo-image reports a remote image at scale 1, and an SVG
 * at its own `width` and `height`), never wider than the text, as tall as its aspect ratio
 * makes it. Until it loads it holds a short box the width of the text.
 *
 * The frame is as wide as the text and no wider than the image, and the image fills the frame
 * at its aspect ratio. Both are percentages, so nothing waits for a layout pass: an image sits
 * inside a line of text, where an inline view's `onLayout` cannot be counted on. Two images in
 * one line stay side by side while they fit. An image never takes `width` with `maxWidth` and
 * `aspectRatio` together: Yoga takes the height from the unclamped width.
 *
 * One that cannot load says so in a quiet line, with its alt text. VoiceOver reads the alt
 * text as the image's label.
 */
export function DocumentImage({ src, alt }: ImageView) {
	// The session's Bearer header, for an image on a server that needs pairing.
	const headers = useDocumentEnvironment().assetHeaders?.(src);
	const [size, setSize] = useState<{ width: number; height: number } | null>(null);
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
	const known = size !== null && size.width > 0 && size.height > 0;
	return (
		<View
			className="my-2"
			style={known ? { width: "100%", maxWidth: size.width } : styles.loadingFrame}
		>
			<Image
				source={{ uri: src, headers }}
				alt={alt}
				accessible={true}
				accessibilityLabel={alt}
				contentFit="contain"
				transition={0}
				onLoad={(event) => setSize({ width: event.source.width, height: event.source.height })}
				onError={() => setFailedSrc(attempt)}
				style={[
					styles.image,
					known ? { width: "100%", aspectRatio: size.width / size.height } : styles.loading,
				]}
			/>
		</View>
	);
}

const styles = StyleSheet.create({
	image: { borderRadius: 6 },
	loadingFrame: { width: "100%" },
	loading: { width: "100%", height: LOADING_HEIGHT },
});
