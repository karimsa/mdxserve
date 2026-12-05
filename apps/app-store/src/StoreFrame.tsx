import type { ReactNode } from "react";
import { Frame, glow } from "./frame";
import { bezelGeometry, type BezelGeometry, type Shot } from "./shots";

export interface StoreFrameProps {
	shot: Shot;
	headline: string;
	subtitle: string;
	/** The capture's URL; undefined draws a labelled placeholder in its place. */
	capture: string | undefined;
	/**
	 * The URL of Apple's bezel for the shot's device (`bezels/`, gitignored); undefined draws the
	 * phone instead, and marks the frame `data-bezel="missing"` when the device has one.
	 */
	bezel: string | undefined;
}

/**
 * One App Store image at its exact pixel size (`Frame`). The iPhone Duo's and the iPad's device is
 * Apple's bezel, drawn over the capture, when the bezel is in `bezels/`; otherwise, and for the
 * iPhone, the phone is drawn.
 */
export function StoreFrame({ shot, headline, subtitle, capture, bezel }: StoreFrameProps) {
	const bezelled = bezelGeometry(shot);
	return (
		<Frame
			shot={shot}
			headline={headline}
			subtitle={subtitle}
			capture={capture}
			captureHint="Run yarn app-store capture, or drop the screenshot into apps/app-store/captures/."
			bezel={bezelled && (bezel === undefined ? "missing" : "apple")}
			renderPhone={
				bezelled && bezel !== undefined
					? (screen) => (
							<BezelPhone geometry={bezelled} bezel={bezel} scale={shot.layout.scale}>
								{screen}
							</BezelPhone>
						)
					: undefined
			}
		/>
	);
}

/**
 * Apple's bezel over the screen: the screen fills the bezel's opening, clipped a little inside
 * its corners, and the bezel's opaque frame and camera are drawn on top.
 */
function BezelPhone({
	geometry,
	bezel,
	scale,
	children,
}: {
	geometry: BezelGeometry;
	bezel: string;
	scale: number;
	children: ReactNode;
}) {
	const { screen, bezel: box } = geometry;
	const { radii } = screen;
	return (
		<div
			style={{
				position: "absolute",
				left: box.x,
				top: box.y,
				width: box.width,
				height: box.height,
				filter: `drop-shadow(${glow(scale)})`,
			}}
		>
			<div
				style={{
					position: "absolute",
					left: screen.x - box.x,
					top: screen.y - box.y,
					width: screen.width,
					height: screen.height,
					borderRadius: `${radii.topLeft}px ${radii.topRight}px ${radii.bottomRight}px ${radii.bottomLeft}px`,
					overflow: "hidden",
					background: "var(--surface-sunken)",
				}}
			>
				{children}
			</div>
			<img
				src={bezel}
				alt=""
				style={{ position: "absolute", inset: 0, display: "block", width: "100%", height: "100%" }}
			/>
		</div>
	);
}
