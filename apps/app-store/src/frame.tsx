import type { ReactNode } from "react";
import { frameGeometry, type FrameShot } from "./frame-geometry";

export interface FrameProps {
	shot: FrameShot;
	headline: string;
	subtitle: string;
	/** The capture's URL; undefined draws a labelled placeholder in its place. */
	capture: string | undefined;
	/** What the placeholder tells the reader to do to make the capture. */
	captureHint: string;
	/**
	 * Draws a phone of the store's own (Apple's bezel) around the screen; without it, or when it
	 * is undefined, the frame draws the phone itself.
	 */
	renderPhone?: ((screen: ReactNode) => ReactNode) | undefined;
	/** Set as the frame's `data-bezel`, for an export that checks it. */
	bezel?: string | undefined;
}

/**
 * One store image at its exact pixel size: the headline and subtitle centred at the top, and
 * the phone holding a capture of the app, running off the bottom edge. The phone is drawn with
 * CSS unless `phone` draws it. Colours and the face come from @mdxserve/ui's tokens (store.css).
 * `data-store-frame` is what an export screenshots; `data-ready` is set once the capture has
 * loaded or failed.
 */
export function Frame({
	shot,
	headline,
	subtitle,
	capture,
	captureHint,
	renderPhone,
	bezel,
}: FrameProps) {
	const geometry = frameGeometry(shot);
	const screenContent = <Screen shot={shot} capture={capture} captureHint={captureHint} />;
	return (
		<div
			data-store-frame={shot.id}
			data-ready={capture === undefined ? "placeholder" : undefined}
			data-bezel={bezel}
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
			{renderPhone ? (
				renderPhone(screenContent)
			) : (
				<DrawnPhone shot={shot}>{screenContent}</DrawnPhone>
			)}
		</div>
	);
}

/** The glow under the phone, the same for the drawn phone and the bezel. */
export function glow(scale: number): string {
	return `0 ${40 * scale}px ${160 * scale}px color-mix(in oklab, var(--teal-400) 22%, transparent)`;
}

/**
 * The phone drawn with CSS: a rounded slab with the screen inset by its padding, and the camera
 * cut-out when the shot's `drawn` style has one.
 */
function DrawnPhone({ shot, children }: { shot: FrameShot; children: ReactNode }) {
	const { phone, screen, camera } = frameGeometry(shot);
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
			{camera ? (
				<div
					style={{
						position: "absolute",
						left: camera.x,
						top: camera.y,
						width: camera.width,
						height: camera.height,
						borderRadius: "50%",
						background: "#000000",
					}}
				/>
			) : null}
		</>
	);
}

/** The capture, filling the screen, or a placeholder for it. */
function Screen({
	shot,
	capture,
	captureHint,
}: {
	shot: FrameShot;
	capture: string | undefined;
	captureHint: string;
}) {
	if (capture === undefined) return <Placeholder shot={shot} captureHint={captureHint} />;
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
function Placeholder({ shot, captureHint }: { shot: FrameShot; captureHint: string }) {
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
				{shot.device.name}, {shot.device.screen.width}×{shot.device.screen.height}. {captureHint}
			</div>
		</div>
	);
}
