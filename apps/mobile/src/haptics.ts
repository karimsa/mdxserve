/**
 * The tick a touch and hold gives as it opens something. iOS's context menu gives its own, and
 * its action sheet fallback none, so here it does nothing; Android's is haptics.android.ts.
 */
export function longPressTick(): void {}
