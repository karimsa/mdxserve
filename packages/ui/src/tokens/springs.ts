/**
 * The springs and short durations both clients move things with. The web client's
 * framer-motion transitions (apps/web/src/motion.ts `TRANSITIONS`) and the app's Reanimated
 * layout transitions read these numbers, which are the web's `--spring-*` tokens
 * (apps/web/src/design/tokens/motion.css). Nothing overshoots past 2% and nothing travels
 * further than it must.
 */
export const SPRINGS = {
	/** Controls: press, toggle knobs, segmented pills (`--spring-snap`). */
	snap: { stiffness: 620, damping: 34, mass: 0.7 },
	/** Surfaces and rows: dialogs, toasts, disclosure, a list re-ordering (`--spring-glide`). */
	glide: { stiffness: 340, damping: 30, mass: 0.9 },
	/**
	 * The app's opening only (apps/mobile/src/opening/motion.ts), and the one deliberate
	 * exception to the 2% rule: a damping ratio of about 0.52 overshoots about 15%, because the
	 * arrow firing off the launch screen has to read as springy.
	 */
	launch: { stiffness: 37.5, damping: 6, mass: 0.9 },
} as const;

/** Tween durations in milliseconds, for opacity and colour only (`TRANSITIONS.fast` and `base`). */
export const DURATIONS = { fast: 120, base: 180 } as const;
