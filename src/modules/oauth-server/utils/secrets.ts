import { createHash, randomBytes } from 'node:crypto';
import { SECRET_BYTES } from '../constants/oauth.constants.js';

/** A code or refresh token: 256 random bits, base64url. */
export function newSecret(): string {
  return randomBytes(SECRET_BYTES).toString('base64url');
}

/** How codes and refresh tokens are stored: hex sha256, never the value itself. */
export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}
