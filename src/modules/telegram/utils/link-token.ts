import { createHash, randomBytes } from 'node:crypto';

/** 32 random bytes as base64url: 43 characters of the 64 that a t.me link may carry. */
export function newLinkToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashLinkToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
