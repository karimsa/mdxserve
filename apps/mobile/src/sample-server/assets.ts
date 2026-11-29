import { Image } from "react-native";

/**
 * The bundled image of a sample document's `getAsset` path, as a URI the image views load, or
 * undefined for a path that is not bundled. The generated map is required on first use.
 */
let bundled: Record<string, number> | undefined;

export function sampleAssetUri(path: string): string | undefined {
	bundled ??= require("../../assets/generated/sample-server/assets.js") as Record<string, number>;
	const asset = bundled[path];
	return asset === undefined ? undefined : Image.resolveAssetSource(asset)?.uri;
}
