import Svg, { Path } from "react-native-svg";
import { useUniwind } from "uniwind";

/**
 * Tailscale's mark as Tailscale publishes it (assets/tailscale, with its source): the paths,
 * fills and opacity of `Tailscale_icon_wht_rgb.svg` (dark backgrounds) and
 * `Tailscale_icon_blk_rgb.svg` (light backgrounds), copied as they are. The test of this file
 * reads those files and checks every value here against them.
 * @internal Exported for its tests.
 */
export const OFFICIAL_MARK = {
	viewBox: "0 0 169 169",
	fill: { dark: "#fff", light: "#1e1e1f" },
	/** The fill opacity of the faint dots (`.st1`). */
	faintOpacity: 0.4,
	dots: [
		{ d: "M30.5,102.5c9.9,0,18-8.1,18-18s-8.1-18-18-18-18,8.1-18,18,8.1,18,18,18Z", faint: false },
		{ d: "M84.5,102.5c9.9,0,18-8.1,18-18s-8.1-18-18-18-18,8.1-18,18,8.1,18,18,18Z", faint: false },
		{ d: "M84.5,156.5c9.9,0,18-8.1,18-18s-8.1-18-18-18-18,8.1-18,18,8.1,18,18,18Z", faint: false },
		{ d: "M138.5,102.5c9.9,0,18-8.1,18-18s-8.1-18-18-18-18,8.1-18,18,8.1,18,18,18Z", faint: false },
		{ d: "M30.5,156.5c9.9,0,18-8.1,18-18s-8.1-18-18-18-18,8.1-18,18,8.1,18,18,18Z", faint: true },
		{ d: "M138.5,156.5c9.9,0,18-8.1,18-18s-8.1-18-18-18-18,8.1-18,18,8.1,18,18,18Z", faint: true },
		{
			d: "M30.5,48.5c9.9,0,18-8.1,18-18s-8.1-18-18-18S12.5,20.6,12.5,30.5s8.1,18,18,18Z",
			faint: true,
		},
		{ d: "M84.5,48.5c9.9,0,18-8.1,18-18s-8.1-18-18-18-18,8.1-18,18,8.1,18,18,18Z", faint: true },
		{ d: "M138.5,48.5c9.9,0,18-8.1,18-18s-8.1-18-18-18-18,8.1-18,18,8.1,18,18,18Z", faint: true },
	],
};

/**
 * Tailscale's mark, `size` points square: the white version in the dark theme and the black
 * one in the light theme, as Tailscale's Brand Toolkit chooses them by the background. Never
 * recoloured. VoiceOver skips it: the text beside it names Tailscale.
 */
export function TailscaleMark({ size }: { size: number }) {
	const dark = useUniwind().theme === "dark";
	const fill = dark ? OFFICIAL_MARK.fill.dark : OFFICIAL_MARK.fill.light;
	return (
		<Svg
			width={size}
			height={size}
			viewBox={OFFICIAL_MARK.viewBox}
			accessibilityElementsHidden={true}
			importantForAccessibility="no-hide-descendants"
			testID={dark ? "tailscale-mark-dark" : "tailscale-mark-light"}
		>
			{OFFICIAL_MARK.dots.map((dot) => (
				<Path
					key={dot.d}
					d={dot.d}
					fill={fill}
					fillOpacity={dot.faint ? OFFICIAL_MARK.faintOpacity : undefined}
				/>
			))}
		</Svg>
	);
}
