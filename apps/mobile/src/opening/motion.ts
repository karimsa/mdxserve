import { DURATIONS, SPRINGS } from "@mdxserve/ui/tokens/springs";

/*
 * How the opening animates away: every number that sets its feel, in one place, to tune from
 * Settings → Gallery → Replay opening. Distances are in units of the logo's 64-unit grid, so
 * they keep their proportion to the tile; times are milliseconds.
 */

/**
 * The spring that fires the arrow off the screen and settles the hash's recoil: `SPRINGS.launch`
 * (packages/ui/src/tokens/springs.ts; tune its three numbers there). Unlike the other shared
 * springs, which overshoot no more than 2%, it is meant to read as a spring: a damping ratio of
 * about 0.52 (damping / 2√(stiffness × mass)) overshoots about 15% where something lands, and a
 * natural frequency of about 6.5 rad/s is slow enough for the arrow's flight to be watched. The
 * arrow leaves the screen before its overshoot, so the overshoot shows on the hash settling back.
 */
export const LAUNCH_SPRING = SPRINGS.launch;

/** The arrow's pull back to the left before it fires, in grid units, and how long it takes. */
export const ANTICIPATION = { distance: 4, duration: 400 } as const;

/** The arrow's length while it is pulled back (squash) and as it flies (stretch). */
export const ARROW_SCALE = { squash: 0.94, stretch: 1.12 } as const;

/** How far the hash and tile kick to the left as the arrow fires, in grid units, and how fast. */
export const RECOIL = { distance: 2.5, duration: 160 } as const;

/** The wordmark fades out from the start. */
export const WORDMARK_FADE = 520;

/** The rest of the lockup and the page behind it fade together once the arrow has gone. */
export const REVEAL = { delay: 860, duration: 520 } as const;

/** With Reduce Motion on, nothing moves: the whole opening cross-fades away. */
export const REDUCED_FADE = DURATIONS.base;

/** How long the opening stays mounted once it starts, a little past its last frame. */
export function openingDuration(reducedMotion: boolean): number {
	return (reducedMotion ? REDUCED_FADE : REVEAL.delay + REVEAL.duration) + 32;
}

/** How long the opening waits for the app before it goes anyway. */
export const READY_TIMEOUT = 3000;
