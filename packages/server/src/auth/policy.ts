/**
 * The lifetimes and limits of both auth modes, in one place so a change of policy is a change
 * of this file.
 */

/** An auth token lives 1 hour (P3). */
export const AUTH_TOKEN_SECONDS = 3600;
/**
 * A refresh token lives 30 days, and every refresh replaces it with one that lives 30 days from
 * then (P4, Karim's decision of 2026-11-28): a device used at least once a month stays paired.
 */
export const REFRESH_TOKEN_SECONDS = 30 * 86_400;
/** A pairing that is not redeemed within 10 minutes is refused (P11). */
export const PAIRING_WINDOW_SECONDS = 600;
/**
 * How long the refresh token a refresh replaced is still accepted (two tabs refreshing at
 * once). Its use after that ends the paired device (R5).
 */
export const REFRESH_RETRY_GRACE_SECONDS = 60;
/** The most paired devices one key has at once. */
export const MAX_PAIRED_DEVICES = 32;
/** The most pairings waiting to be redeemed at once. */
export const MAX_PENDING_PAIRINGS = 8;
/** Auth mode `open`: how many codeless redeems one remote address may make within the window. */
export const OPEN_REDEEMS_PER_WINDOW = 5;
export const OPEN_REDEEM_WINDOW_SECONDS = 60;
/** How many remote addresses the rate limit and the refusal log remember at once. */
export const MAX_TRACKED_ADDRESSES = 1024;
/** A refused codeless redeem is logged at most once in this long per address. */
export const REFUSAL_LOG_SECONDS = 60;
