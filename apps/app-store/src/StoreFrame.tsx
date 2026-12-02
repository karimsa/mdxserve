import type { ReactNode } from "react";
import { bezelGeometry, frameGeometry, type BezelGeometry, type Shot } from "./shots";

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
 * One App Store image at its exact pixel size: the headline and subtitle centred at the top, and
 * the phone holding a capture of the app, running off the bottom edge. The iPhone Duo's and the
 * iPad's device is Apple's bezel, drawn over the capture, when the bezel is in `bezels/`;
 * otherwise, and for the iPhone, the phone is drawn. Colours and the face come from @mdxserve/ui's tokens (store.css).
 * `data-store-frame` is what `yarn app-store export` screenshots; `data-ready` is set once the
 * capture has loaded or failed.
 */
export function StoreFrame({ shot, headline, subtitle, capture, bezel }: StoreFrameProps) {
	const geometry = frameGeometry(shot);
	const bezelled = bezelGeometry(shot);
	const screenContent = <Screen shot={shot} capture={capture} />;
	return (
		<div
			data-store-frame={shot.id}
			data-ready={capture === undefined ? "placeholder" : undefined}
			data-bezel={bezelled && (bezel === undefined ? "missing" : "apple")}
			style={{
				position: "relative",
				width: shot.canvas.width,
				height: shot.canvas.height,
				overflow: "hidden",
				background: "var(--surface-page)",
				fontFamily: "var(--font-core)",
			}}
		>
			<div
				style={{
					position: "absolute",
					top: geometry.text.top,
					left: geometry.text.sideMargin,
					right: geometry.text.sideMargin,
					display: "flex",
					flexDirection: "column",
					gap: geometry.text.gap,
					textAlign: "center",
				}}
			>
				<h1
					style={{
						margin: 0,
						fontSize: geometry.headline.size,
						fontWeight: 800,
						letterSpacing: geometry.headline.tracking,
						lineHeight: 1.04,
						color: "var(--text-heading)",
						textWrap: "balance",
					}}
				>
					{headline}
				</h1>
				<p
					style={{
						margin: 0,
						fontSize: geometry.subtitle.size,
						fontWeight: 500,
						lineHeight: 1.3,
						color: "var(--text-muted)",
						textWrap: "balance",
					}}
				>
					{subtitle}
				</p>
			</div>
			{bezelled && bezel !== undefined ? (
				<BezelPhone geometry={bezelled} bezel={bezel} scale={shot.layout.scale}>
					{screenContent}
				</BezelPhone>
			) : (
				<DrawnPhone shot={shot}>{screenContent}</DrawnPhone>
			)}
		</div>
	);
}

/** The glow under the phone, the same for the drawn phone and the bezel. */
function glow(scale: number): string {
	return `0 ${40 * scale}px ${160 * scale}px color-mix(in oklab, var(--teal-400) 22%, transparent)`;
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

/** The phone drawn with CSS: a rounded slab with the screen inset by its padding. */
function DrawnPhone({ shot, children }: { shot: Shot; children: ReactNode }) {
	const { phone, screen } = frameGeometry(shot);
	return (
		<>
			<div
				style={{
					position: "absolute",
					left: phone.x,
					top: phone.y,
					width: phone.width,
					height: phone.height,
					boxSizing: "border-box",
					borderRadius: phone.radius,
					background: "var(--border-default)",
					boxShadow: `0 0 0 ${2 * shot.layout.scale}px var(--border-strong), ${glow(shot.layout.scale)}`,
				}}
			/>
			<div
				style={{
					position: "absolute",
					left: screen.x,
					top: screen.y,
					width: screen.width,
					height: screen.height,
					borderRadius: screen.radius,
					overflow: "hidden",
					background: "var(--surface-sunken)",
				}}
			>
				{children}
			</div>
		</>
	);
}

/** The capture, filling the screen, or a placeholder for it. */
function Screen({ shot, capture }: { shot: Shot; capture: string | undefined }) {
	if (capture === undefined) return <Placeholder shot={shot} />;
	return (
		<img
			src={capture}
			alt=""
			onLoad={(event) =>
				event.currentTarget.closest("[data-store-frame]")?.setAttribute("data-ready", "capture")
			}
			onError={(event) =>
				event.currentTarget.closest("[data-store-frame]")?.setAttribute("data-ready", "failed")
			}
			style={{ display: "block", width: "100%", height: "100%", objectFit: "cover" }}
		/>
	);
}

/** Stands in for a capture that has not been made: says which, and how to make it. */
function Placeholder({ shot }: { shot: Shot }) {
	const { scale } = shot.layout;
	return (
		<div
			style={{
				display: "flex",
				height: "100%",
				flexDirection: "column",
				alignItems: "center",
				justifyContent: "center",
				gap: 24 * scale,
				padding: 80 * scale,
				boxSizing: "border-box",
				textAlign: "center",
				border: `${4 * scale}px dashed var(--border-strong)`,
				borderRadius: "inherit",
				color: "var(--text-subtle)",
			}}
		>
			<div style={{ fontSize: 56 * scale, fontWeight: 700, color: "var(--text-muted)" }}>
				No capture: {shot.id}.png
			</div>
			<div style={{ fontSize: 36 * scale, fontWeight: 500 }}>
				{shot.device.name}, {shot.device.screen.width}×{shot.device.screen.height}. Run yarn
				app-store capture, or drop the screenshot into apps/app-store/captures/.
			</div>
		</div>
	);
}
