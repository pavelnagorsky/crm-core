const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Refresh token lifetime in days. Single source of truth shared by the signed
 * JWT (expiresIn), the stored refreshToken.expiryDate, and the cookie maxAge.
 */
export const REFRESH_TOKEN_TTL_DAYS = 30;

/** Refresh token lifetime in milliseconds — used for the cookie maxAge. */
export const REFRESH_TOKEN_TTL_MS = REFRESH_TOKEN_TTL_DAYS * DAY_MS;

/**
 * JWT `expiresIn` durations. Secrets remain in env; lifetimes live in code.
 * Values use the `ms`/jsonwebtoken duration syntax.
 */
export const jwtExpirationConfig = {
  accessToken: '2h',
  emailToken: '5d',
  refreshToken: `${REFRESH_TOKEN_TTL_DAYS}d`,
} as const;

/** How long a code sent by email (new password, new email) stays valid. */
export const ACCOUNT_CODE_TTL_MINUTES = 15;

/** Minimum interval between two codes of one purpose for one user. */
export const ACCOUNT_CODE_RESEND_COOLDOWN_SECONDS = 60;

/** Minimum interval between two confirmation emails for one user. */
export const EMAIL_CONFIRMATION_RESEND_COOLDOWN_SECONDS = 60;

/** Failed guesses allowed for one code. */
export const ACCOUNT_CODE_MAX_ATTEMPTS = 5;
