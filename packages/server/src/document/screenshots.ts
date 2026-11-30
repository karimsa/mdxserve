import type { Image, ImageReference, PhrasingContent } from "mdast";
import type { MdxJsxTextElement } from "mdast-util-mdx";

/**
 * An image is shown as the `Screenshot` builtin when its source contains
 * "screenshot", in any case, and it is alone in its paragraph (see `loneImage`).
 */
export function isScreenshotSrc(src: string): boolean {
	return /screenshot/i.test(src);
}

/**
 * The one image a paragraph holds, with nothing beside it but whitespace: a
 * Markdown image, a reference image or an `<img>`. Undefined when the
 * paragraph holds anything else, so an image inside a sentence, a link or a
 * row of images stays an inline image.
 */
export function loneImage(
	children: readonly PhrasingContent[],
): Image | ImageReference | MdxJsxTextElement | undefined {
	const content = children.filter((child) => child.type !== "text" || child.value.trim() !== "");
	if (content.length !== 1) return undefined;
	const [only] = content;
	if (only.type === "image" || only.type === "imageReference") return only;
	if (only.type === "mdxJsxTextElement" && only.name === "img") return only;
	return undefined;
}
