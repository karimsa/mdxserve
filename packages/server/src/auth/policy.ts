/**
 * The lifetimes and limits of auth mode `jwt`, in one place so a change of policy is a change
 * of this file.
 */

/** An auth token lives 1 hour (P3). */
export const AUTH_TOKEN_SECONDS = 3600;
/** A refresh token lives 24 hours (P4). */
export const REFRESH_TOKEN_SECONDS = 86_400;
/** A pairing that is not redeemed within 10 minutes is refused (P11). */
export const PAIRING_WINDOW_SECONDS = 600;
/** A CLI token lives 60 seconds and is only ever used by the process that signed it. */
export const CLI_TOKEN_SECONDS = 60;
/**
 * Whether a refresh also returns a new refresh token with a new `REFRESH_TOKEN_SECONDS`
 * (sliding refresh). Fixed, as asked: a pairing ends 24 hours after it was redeemed, however
 * often it is refreshed. `AuthService` reads it through `refreshSlides` only.
 */
export const REFRESH_SLIDES = false;
/**
 * With sliding refresh, how long the refresh token a refresh replaced is still accepted (two
 * tabs refreshing at once). Its use after that ends the session.
 */
export const REFRESH_RETRY_GRACE_SECONDS = 60;
/** The most paired devices one key has at once. */
export const MAX_ACTIVE_SESSIONS = 32;
/** The most pairings waiting to be redeemed at once. */
export const MAX_PENDING_PAIRINGS = 8;
