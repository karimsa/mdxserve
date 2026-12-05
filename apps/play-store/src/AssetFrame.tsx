import type { ReactNode } from "react";
import { ASSETS, type AssetId } from "./shots";

/**
 * One of the two images that are not captures, at its exact pixel size, on the app's page colour.
 * `data-store-frame` is what the export screenshots; `data-ready` is set once every image in it
 * has loaded (`data-ready="capture"`, as a shot's frame does).
 */
export function AssetFrame({ id, children }: { id: AssetId; children: ReactNode }) {
	const { canvas } = ASSETS.find((asset) => asset.id === id) ?? ASSETS[0];
	return (
		<div
			data-store-frame={id}
			data-ready="capture"
			style={{
				position: "relative",
				width: canvas.width,
				height: canvas.height,
				overflow: "hidden",
				background: "var(--surface-page)",
				fontFamily: "var(--font-core)",
			}}
		>
			{children}
		</div>
	);
}
