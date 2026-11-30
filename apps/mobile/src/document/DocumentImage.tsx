import { Image } from "expo-image";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useDocumentEnvironment, type ImageView } from "@mdxserve/ui/document/environment";

/** How tall an image's box is until the image says its own size. */
const LOADING_HEIGHT = 96;

/**
 * A document's image through expo-image (cached on the device). Until it loads it holds a box
 * the width of the text; then it takes its own size, never wider than the text, at its aspect
 * ratio. Its width and height are worked out here from the text's width (`imageBox`), not left
 * to `maxWidth` and `aspectRatio`: Yoga takes the height from the unclamped width, so a wide
 * image drew in a box as tall as its own pixel width, the picture centred in empty space. One that cannot load says so in a quiet line, with its alt text. VoiceOver reads the
 * alt text as the image's label.
 */
export function DocumentImage({ src, alt }: ImageView) {
	// The session's Bearer header, for an image on a server that needs pairing.
	const headers = useDocumentEnvironment().assetHeaders?.(src);
	const [size, setSize] = useState<{ width: number; height: number } | null>(null);
	const [available, setAvailable] = useState<number | null>(null);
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
	const style = (size && available !== null ? imageBox(size, available) : null) ?? styles.loading;
	return (
		<View
			className="my-2 w-full"
			onLayout={(event) => setAvailable(event.nativeEvent.layout.width)}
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
				style={[styles.image, style]}
			/>
		</View>
	);
}

/**
 * The box an image of `size` takes in `available` points of width: its own size, scaled down
 * to fit, never up. Null for an image with no size.
 */
function imageBox(
	size: { width: number; height: number },
	available: number,
): { width: number; height: number } | null {
	if (!(size.width > 0 && size.height > 0 && available > 0)) return null;
	const width = Math.min(size.width, available);
	return { width, height: (width * size.height) / size.width };
}

const styles = StyleSheet.create({
	image: { borderRadius: 6 },
	loading: { width: "100%", height: LOADING_HEIGHT },
});
