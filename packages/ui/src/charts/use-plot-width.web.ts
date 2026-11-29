import type { PlotWidth } from "./use-plot-width";

/** The width an inline chart is drawn at on the web, where it then stretches to the card. */
const INLINE_WIDTH = 640;

/**
 * The web draws an inline chart 640 wide and stretches the SVG to the card, so a window resize
 * scales it with the card and there is nothing to measure or animate.
 */
export function usePlotWidth(): PlotWidth {
	return { width: INLINE_WIDTH };
}
