import { frameGeometry, type Shot } from "./shots";

export interface StoreFrameProps {
	shot: Shot;
	headline: string;
	subtitle: string;
	/** The capture's URL; undefined draws a labelled placeholder in its place. */
	capture: string | undefined;
}

/**
 * One App Store image at its exact pixel size: the headline and subtitle centred at the top, and
 * the phone holding a capture of the app, running off the bottom edge. Colours and the face come
 * from @mdxserve/ui's tokens (store.css). `data-store-frame` is what `yarn app-store export`
 * screenshots; `data-ready` is set once the capture has loaded or failed.
 */
export function StoreFrame({ shot, headline, subtitle, capture }: StoreFrameProps) {
	const geometry = frameGeometry(shot);
	const { phone, screen } = geometry;
	return (
		<div
			data-store-frame={shot.id}
			data-ready={capture === undefined ? "placeholder" : undefined}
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
					boxShadow: `0 0 0 ${2 * shot.layout.scale}px var(--border-strong), 0 ${40 * shot.layout.scale}px ${160 * shot.layout.scale}px color-mix(in oklab, var(--teal-400) 22%, transparent)`,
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
				{capture === undefined ? (
					<Placeholder shot={shot} />
				) : (
					<img
						src={capture}
						alt=""
						onLoad={(event) =>
							event.currentTarget
								.closest("[data-store-frame]")
								?.setAttribute("data-ready", "capture")
						}
						onError={(event) =>
							event.currentTarget
								.closest("[data-store-frame]")
								?.setAttribute("data-ready", "failed")
						}
						style={{ display: "block", width: "100%", height: "100%", objectFit: "cover" }}
					/>
				)}
			</div>
		</div>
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
