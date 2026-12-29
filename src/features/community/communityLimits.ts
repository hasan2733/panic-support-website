/** Shared community content limits (local prototype + Firestore backend). */
export const POST_TITLE_MIN = 4;
export const POST_TITLE_MAX = 120;
export const POST_BODY_MIN = 10;
export const POST_BODY_MAX = 2000;
export const COMMENT_BODY_MIN = 2;
export const COMMENT_BODY_MAX = 1000;

/**
 * Per-account write cooldowns. Mirrored in firestore.rules, which is the
 * enforcing side; these values only drive the friendly client message.
 */
export const POST_COOLDOWN_MS = 60_000;
export const COMMENT_COOLDOWN_MS = 15_000;
export const REPORT_COOLDOWN_MS = 30_000;

/** Distinct reporters needed before approved content auto-hides for review. */
export const AUTO_HIDE_REPORT_THRESHOLD = 3;

/** Content-warning label length cap. */
export const CONTENT_WARNING_MAX = 80;
