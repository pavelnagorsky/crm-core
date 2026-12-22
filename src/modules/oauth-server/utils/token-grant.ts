import { REFRESH_TOKEN_TTL_MS } from '../constants/oauth.constants.js';
import { OAuthErrorCode } from '../enums/oauth-error-code.enum.js';
import { normalizeResource } from './normalize-resource.js';
import { oauthError } from './oauth-error.js';

export const invalidGrant = () => oauthError(OAuthErrorCode.INVALID_GRANT);

/** `resource` is optional on the token endpoint; when sent it must name this server. */
export function checkTokenResource(value: unknown, expected: string): void {
  if (value === undefined) return;
  if (normalizeResource(value) !== expected)
    throw oauthError(
      OAuthErrorCode.INVALID_TARGET,
      'resource is not this server',
    );
}

/** 30 days from now, never past the connection's end of life. */
export function refreshExpiry(now: Date, expiresAt: Date | null): Date {
  const sliding = new Date(now.getTime() + REFRESH_TOKEN_TTL_MS);
  return expiresAt && expiresAt < sliding ? expiresAt : sliding;
}
