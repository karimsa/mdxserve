import { Image } from "expo-image";
import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useDocumentEnvironment, type ImageView } from "@mdxserve/ui/document/environment";
import { fetchSvgSize, type ImageSize } from "./svg-size";

/** The box an image holds until its size is known: about a line of text, not the text's width. */
const LOADING_SIZE = 24;

/** Whether `src` names an SVG by its path, before it has loaded. */
function looksSvg(src: string): boolean {
	return /\.svg(?:[?#]|$)/i.test(src);
}

/**
 * The size an image is laid out at: an `<img>`'s own `width` and `height` first (one of them
 * scaled to the image's aspect ratio when only one is given), else the image's own size.
 */
function layoutSize(
	natural: ImageSize | null,
	width: number | undefined,
	height: number | undefined,
): ImageSize | null {
	if (width !== undefined && height !== undefined) return { width, height };
	if (natural === null) return null;
	if (width !== undefined) return { width, height: (width * natural.height) / natural.width };
	if (height !== undefined) return { width: (height * natural.width) / natural.height, height };
	return natural;
}

/**
 * A document's image through expo-image (cached on the device), sized as the web sizes an
 * `<img>`: at the `<img>`'s own `width` and `height` when it gives them, else one image pixel to
 * a point, never wider than the text, as tall as its aspect ratio makes it. expo-image reports a
 * remote bitmap at scale 1, but an SVG larger than it says it is (a 80×20 badge filled the
 * text's width), so an SVG's size is read from its own markup (`fetchSvgSize`). Until its size
 * is known it holds a box about a line tall.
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
export function DocumentImage({ src, alt, width, height }: ImageView) {
	// The session's Bearer header, for an image on a server that needs pairing.
	const headers = useDocumentEnvironment().assetHeaders?.(src);
	const [loaded, setLoaded] = useState<ImageSize | null>(null);
	const [svg, setSvg] = useState<{ src: string; size: ImageSize | null } | null>(null);
	// The `src` expo-image said is an SVG, for one whose path does not say so (a shields.io badge).
	const [svgSource, setSvgSource] = useState<string | null>(null);
	const isSvg = looksSvg(src) || svgSource === src;
	const authorization = headers?.Authorization;
	useEffect(() => {
		if (!isSvg) return;
		let current = true;
		void fetchSvgSize(src, authorization ? { Authorization: authorization } : undefined).then(
			(size) => {
				if (current) setSvg({ src, size });
			},
		);
		return () => {
			current = false;
		};
	}, [isSvg, src, authorization]);
	// An SVG waits for its markup's size; one that says none falls back to what expo-image says.
	const svgRead = svg !== null && svg.src === src;
	const natural = isSvg ? (svgRead ? (svg.size ?? loaded) : null) : loaded;
	const size = layoutSize(natural, width, height);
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
				onLoad={(event) => {
					setLoaded({ width: event.source.width, height: event.source.height });
					if (event.source.mediaType === "image/svg+xml") setSvgSource(src);
				}}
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
	loadingFrame: { width: LOADING_SIZE },
	loading: { width: LOADING_SIZE, height: LOADING_SIZE },
});
