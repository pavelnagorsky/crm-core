const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/** A started connection waits for «Разрешить» this long. */
export const AUTHORIZATION_REQUEST_TTL_MS = 10 * MINUTE_MS;
/** The code after «Разрешить» is exchanged within this time. */
export const AUTHORIZATION_CODE_TTL_MS = MINUTE_MS;

export const BRAND_ACCESS_TOKEN_TTL_S = 60 * 60;
export const PLATFORM_ACCESS_TOKEN_TTL_S = 15 * 60;
/** Hard end of life of a platform admin's connection. */
export const PLATFORM_CONNECTION_LIFE_MS = 90 * DAY_MS;

/** Refresh tokens slide by this much on every exchange, never past the connection's end of life. */
export const REFRESH_TOKEN_TTL_MS = 30 * DAY_MS;
/** The previous refresh token within this time after a rotation is a retry, later it is a theft. */
export const REFRESH_RETRY_WINDOW_MS = MINUTE_MS;

/** `lastUsedAt` is written at most this often per connection. */
export const LAST_USED_WRITE_INTERVAL_MS = 10 * MINUTE_MS;
/** A brand connection without requests this long is revoked by the nightly cleanup. */
export const BRAND_IDLE_REVOKE_MS = 90 * DAY_MS;
/** The same for a platform admin's connection. */
export const PLATFORM_IDLE_REVOKE_MS = 30 * DAY_MS;
/** Registered programs without connections are deleted after this time. */
export const DCR_CLIENT_RETENTION_MS = 30 * DAY_MS;
/** Revoked connections are deleted with their call log after this time. */
export const REVOKED_CONNECTION_RETENTION_MS = 90 * DAY_MS;

/** 256 bits of randomness for codes and refresh tokens. */
export const SECRET_BYTES = 32;

/** Consent screen and the admin page on the cabinet domain. */
export const CONSENT_SCREEN_PATH = '/oauth/consent';
export const ADMIN_AI_AGENTS_PATH = '/admin/ai?tab=connections';

/** Client ID Metadata Document download limits. */
export const CIMD_TIMEOUT_MS = 5_000;
export const CIMD_MAX_BYTES = 64 * 1024;
/** Cached by the document's cache headers, never longer. */
export const CIMD_MAX_CACHE_MS = DAY_MS;

export const CLIENT_NAME_MAX_LENGTH = 200;
export const REDIRECT_URI_MAX_LENGTH = 2048;
export const STATE_MAX_LENGTH = 1024;
export const CLIENT_ID_MAX_LENGTH = 512;
export const DCR_MAX_REDIRECT_URIS = 10;

/** Hostnames shown as `localhost`: programs on the person's own computer (Claude Code, Cursor). */
export const LOOPBACK_HOSTS: ReadonlySet<string> = new Set([
  'localhost',
  '127.0.0.1',
  '[::1]',
]);
